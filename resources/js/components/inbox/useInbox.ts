import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { send, refresh } from '@/lib/api';
import { showWaiting } from '@/lib/notifications';
import { settleScreen } from '@/lib/openAtOnce';
import { recall, remember } from '@/lib/seen';
import type { InboxRow, CardState, ShownNote } from '@/types';
import { returnDate, failure, writeRequest, type Action, type Failure } from './requests';

export type { InboxRow } from '@/types';

export type Reading = Pick<
    ShownNote,
    | 'space'
    | 'number'
    | 'title'
    | 'body'
    | 'tags'
    | 'text_version'
    | 'can_write'
    | 'origin'
    | 'at'
    | 'by'
    | 'citations'
    | 'card'
    | 'assignees'
    | 'states'
> & { state: CardState | null };

export interface Inbox {
    person: number;
    today: string;
    rows: InboxRow[];
    snoozed: InboxRow[];
    note: Reading | null;
}

interface Selection {
    number?: number;
    later?: boolean;
    fetched?: boolean;
}

const INBOX = '/inbox';

async function read(person: number, { number, later }: Selection, signal: AbortSignal) {
    const params = new URLSearchParams();
    if (number !== undefined) params.set('number', String(number));
    if (later) params.set('later', 'true');
    const path = INBOX + (params.size ? '?' + params : '');
    const reply = await send<Inbox>('get', path, undefined, {}, signal);
    if ((reply.ok && reply.body?.person !== person) || reply.status === 401) {
        window.location.reload();
        return null;
    }
    if (reply.status === 0 || reply.status >= 500) return undefined;
    return reply.ok ? reply.body : null;
}

function seen(person: number): Inbox | undefined {
    const inbox = recall<Inbox>(INBOX);
    return inbox?.person === person ? inbox : undefined;
}

export function useInbox(person: number, initial?: Inbox, awaited = false) {
    const seeded = initial && initial.person === person ? initial : undefined;
    const [data, setData] = useState<Inbox | null | undefined>(() => seeded ?? seen(person));
    useEffect(() => {
        if (data) remember(INBOX, data);
    }, [data]);
    const [query, setQuery] = useState<Selection>(() =>
        seeded
            ? { number: seeded.note?.number, fetched: true }
            : {
                  number: data?.rows.find((row) => row.number === data.note?.number)?.number,
                  fetched: data !== undefined,
              },
    );
    const [busy, setBusy] = useState(false);
    const [prev, setPrev] = useState(seeded);
    if (prev !== seeded) {
        setPrev(seeded);
        if (seeded && !busy) {
            setData(seeded);
            const first = seeded.note?.number;
            setQuery((asked) =>
                asked.number === undefined || asked.number === first ? { number: first, fetched: true } : { ...asked },
            );
        }
    }
    const [problem, report] = useState<Failure & { number: number }>();
    const waiting = data?.rows.length;
    useEffect(() => {
        if (waiting !== undefined) showWaiting(waiting);
    }, [waiting]);
    const visible = data && (query.later ? [...data.snoozed, ...data.rows] : data.rows);
    const selected =
        visible?.find((row) => row.number === query.number) ??
        visible?.find((row) => row.number === data?.note?.number) ??
        visible?.[0];

    const reload = useCallback(() => {
        if (awaited) settleScreen();
        setQuery((current) => ({ number: current.number ?? selected?.number, later: current.later }));
    }, [selected?.number, awaited]);

    const receive = useEffectEvent((fresh: Inbox | null | undefined) => {
        if (fresh === undefined && data && data.note?.number === selected?.number) return;
        const all = fresh && [...fresh.rows, ...fresh.snoozed];
        const current = new Set(all?.map((row) => row.number));
        if (fresh && data && [...data.rows, ...data.snoozed].some((old) => !current.has(old.number))) {
            void refresh(['spaces']);
        }
        const updated = all?.find((row) => row.number === selected?.number);
        if (fresh && !updated && selected && visible) {
            const index = visible.indexOf(selected);
            const next =
                visible.slice(index + 1).find((r) => current.has(r.number)) ??
                visible.slice(0, index).findLast((r) => current.has(r.number));
            if (next && next.number !== fresh.note?.number) {
                setQuery({ number: next.number, later: query.later });
            }
        }
        if (fresh && problem?.message === 'unconfirmed') {
            const row = all?.find((r) => r.number === problem.number);
            report(
                row && problem.date && row.until !== returnDate(problem.date, fresh.today)
                    ? { ...problem, message: 'dateFailed' }
                    : undefined,
            );
        } else if (
            updated &&
            selected &&
            updated.revision !== selected.revision &&
            !(
                selected.assigned &&
                !updated.assigned &&
                updated.message === selected.message &&
                updated.proposal === selected.proposal &&
                updated.until === selected.until
            )
        ) {
            report({
                number: updated.number,
                message: 'requestChanged',
                date: problem?.number === updated.number ? problem.date : undefined,
            });
        }

        setData(fresh ?? null);
    });

    useEffect(() => {
        if (busy || awaited) return;
        const controller = new AbortController();
        let timer: number;
        let number = query.number;
        async function load() {
            if (document.hidden) return;
            const fresh = await read(
                person,
                { number, later: query.later },
                AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
            );
            if (controller.signal.aborted) return;
            receive(fresh);
            if (fresh) number = fresh.note?.number;
            if (fresh !== null) timer = window.setTimeout(load, 5000);
        }
        if (query.fetched) timer = window.setTimeout(load, 5000);
        else void load();
        const resume = () => setQuery({ number, later: query.later });
        document.addEventListener('visibilitychange', resume);
        return () => {
            document.removeEventListener('visibilitychange', resume);
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [person, query, busy, awaited]);

    async function act(action: Action) {
        if (!data || !selected || busy) return;
        const { number, revision } = selected;
        const index = data.rows.indexOf(selected);
        const next = data.rows[index + 1] ?? data.rows[index - 1];
        const date = typeof action === 'object' ? returnDate(action.until, data.today) : null;
        const target = { number: selected.until ? number : next?.number, later: !!selected.until && !!date };
        if (awaited) settleScreen();
        setBusy(true);
        report(undefined);
        if (action !== 'clear') {
            const moved = { ...selected, until: date };
            const rows = data.rows.filter((r) => r !== selected);
            const snoozed = data.snoozed.filter((r) => r !== selected);
            if (date) {
                snoozed.push(moved);
                snoozed.sort((a, b) => a.until!.localeCompare(b.until!));
            } else rows.unshift(moved);
            setData({ ...data, rows, snoozed });
            setQuery(target);
        }
        const result = await writeRequest(number, { person, revision }, action);
        const fresh = await read(
            person,
            result.ok ? target : { number, later: !!selected.until },
            AbortSignal.timeout(15000),
        );
        const remaining = fresh && [...fresh.rows, ...fresh.snoozed].find((row) => row.number === number);
        const issue = failure(
            action,
            revision,
            fresh?.today ?? data.today,
            remaining ? { ...remaining, active: true } : fresh ? { active: false, revision, until: null } : undefined,
        );
        if (!result.ok && !remaining) void refresh(['spaces']);
        setData(fresh ?? null);
        if (issue) report({ number, ...issue });
        setQuery({
            number: issue ? number : fresh?.note?.number,
            later: issue ? !!(remaining ?? selected).until : target.later,
            fetched: true,
        });
        setBusy(false);
        return issue ? undefined : (remaining?.until ?? null);
    }

    return {
        data,
        selected,
        open: !!query.later,
        select: (number?: number, later = query.later) => {
            if (busy) return;
            report(undefined);
            setQuery({ number, later });
        },
        busy,
        act,
        problem,
        dismiss: () => report(undefined),
        retry: reload,
    };
}
