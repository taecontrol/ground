import { useEffect, useEffectEvent, useState } from 'react';
import { send, refresh } from '@/lib/api';
import type { Assignee, Card, CardState, NoteCitation, NoteWriter } from '@/types';

export interface InboxRow {
    number: number;
    space: string;
    title: string;
    due: string | null;
    revision: number;
    assigned: boolean;
    explicit: boolean;
    sender: Assignee;
    message: string | null;
    proposal: string | null;
    conversation_url: string | null;
}

export interface Reading {
    number: number;
    origin: NoteWriter;
    state: CardState | null;
    card: Card;
    body: string;
    citations: NoteCitation[];
}

interface Inbox {
    person: number;
    today: string;
    rows: InboxRow[];
    note: Reading | null;
}

async function read(person: number, number?: number, signal?: AbortSignal) {
    const path = number === undefined ? '/inbox' : '/inbox?number=' + number;
    const reply = await send<Inbox>('get', path, undefined, {}, signal);
    if ((reply.ok && reply.body?.person !== person) || reply.status === 401) {
        window.location.reload();
        return null;
    }
    if (reply.status === 0 || reply.status >= 500) return undefined;
    return reply.ok ? reply.body : null;
}

export function useInbox(person: number) {
    const [data, setData] = useState<Inbox | null>();
    const [query, setQuery] = useState<{ number?: number; fetched?: boolean }>({});
    const [busy, setBusy] = useState(false);
    const [problem, report] = useState<{ number: number; message: 'requestChanged' | 'clearFailed' | 'unconfirmed' }>();
    const selected =
        data?.rows.find((row) => row.number === query.number) ??
        data?.rows.find((row) => row.number === data.note?.number) ??
        data?.rows[0];

    const receive = useEffectEvent((fresh: Inbox | null | undefined) => {
        if (fresh === undefined && data && data.note?.number === selected?.number) return;
        const current = new Set(fresh?.rows.map((row) => row.number));
        if (fresh && data?.rows.some((old) => !current.has(old.number))) {
            void refresh(['spaces']);
        }
        const updated = fresh?.rows.find((row) => row.number === selected?.number);
        if (updated && updated.revision !== selected?.revision) {
            report({ number: updated.number, message: 'requestChanged' });
        }
        if (fresh && !data) report(undefined);
        setData(fresh ?? null);
    });

    useEffect(() => {
        if (busy) return;
        const controller = new AbortController();
        let timer: number;
        let number = query.number;
        async function load() {
            if (document.hidden) return;
            const fresh = await read(person, number, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
            if (controller.signal.aborted) return;
            receive(fresh);
            if (fresh) number = fresh.note?.number;
            if (fresh !== null) timer = window.setTimeout(load, 5000);
        }
        if (query.fetched) timer = window.setTimeout(load, 5000);
        else void load();
        const resume = () => setQuery({ number });
        document.addEventListener('visibilitychange', resume);
        return () => {
            document.removeEventListener('visibilitychange', resume);
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [person, query, busy]);

    async function clear() {
        if (!data || !selected || busy) return;
        const { number, revision } = selected;
        const index = data.rows.indexOf(selected);
        const next = data.rows[index + 1] ?? data.rows[index - 1];
        setBusy(true);
        report(undefined);
        const result = await send('delete', '/inbox/' + number, { person, revision }, {}, AbortSignal.timeout(15000));
        const fresh = await read(person, result.ok ? next?.number : number, AbortSignal.timeout(15000));
        setData(fresh ?? null);
        const remaining = fresh?.rows.find((row) => row.number === number);
        if (!fresh) {
            report({ number, message: 'unconfirmed' });
        } else if (remaining) {
            report({ number, message: remaining.revision === revision ? 'clearFailed' : 'requestChanged' });
        } else if (!result.ok) {
            void refresh(['spaces']);
        }
        setQuery({ number: remaining?.number ?? fresh?.note?.number, fetched: true });
        setBusy(false);
    }

    return {
        data,
        selected,
        select: (number: number) => setQuery({ number }),
        busy,
        clear,
        problem,
        retry: () => setQuery({}),
    };
}
