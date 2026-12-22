import { router } from '@inertiajs/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { send } from '@/lib/api';
import { keepsUnsaved, writeUnsaved } from '@/lib/unsaved';
import type { InboxRow, NoteWriter, ShownNote } from '@/types';

export interface RequestEvent {
    recipient: number;
    recipient_name: string;
    revision: number;
    action:
        | 'requested'
        | 'updated'
        | 'snoozed'
        | 'replied'
        | 'saved'
        | 'processed'
        | 'assigned'
        | 'unassigned'
        | 'completed'
        | 'withdrawn';
    active: boolean;
    author: number;
    by: NoteWriter;
    at: string;
    message: string | null;
    proposal: string | null;
    reply: string | null;
    reply_to_revision: number | null;
    text_version: number;
    card_version: number;
}

export interface RequestLog {
    person: number;
    requests: RequestEvent[];
}

export function historyOf(number: number, signal: AbortSignal) {
    return send<RequestLog>('get', `/notes/${number}/versions`, undefined, {}, signal);
}

type Attempt = Pick<InboxRow, 'revision'> & { text_version: number; card_version: number };
type Seen = Attempt & Partial<Pick<InboxRow, 'message' | 'proposal'>>;
type Draft = {
    person: number;
    number: number;
    start: number;
    text: string;
    seen?: Seen;
    pending?: boolean;
    failed?: Attempt;
};
type Page = Pick<ShownNote, 'can_write' | 'text_version' | 'card' | 'number'>;

let drafts: Draft[] = [];
let found: Draft[] = [];
let spare: Draft[] = [];
let offered: Draft[] = [];
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
function replace(old?: Draft, next?: Draft) {
    drafts = drafts.filter((d) => d !== old);
    if (next) drafts.push(next);
    changed();
}

function changed() {
    found = found.filter((draft) => drafts.includes(draft));
    offered = [...found, ...spare];
    writeUnsaved();
    listeners.forEach((listener) => listener());
}

export type FoundReply = Pick<Draft, 'number' | 'start' | 'text'>;

export function useFoundReplies(): FoundReply[] {
    return useSyncExternalStore(
        subscribe,
        () => offered,
        () => offered,
    );
}

const sameReply = (one: Draft, other: Draft) => one.number === other.number && one.start === other.start;

export function openReply(reply: FoundReply) {
    const chosen = spare.find((draft) => draft === reply);
    if (chosen) {
        const replaced = drafts.filter((draft) => sameReply(draft, chosen));
        drafts = [...drafts.filter((draft) => !replaced.includes(draft)), chosen];
        spare = [...spare.filter((draft) => draft !== chosen), ...replaced];
    }
    found = found.filter((draft) => draft !== reply);
    changed();
    router.visit(`/?note=${reply.number}`);
}

export function discardReply(reply: FoundReply) {
    spare = spare.filter((draft) => draft !== reply);
    replace(drafts.find((draft) => draft === reply));
}

function isDraft(item: unknown): item is Draft {
    const draft = item as Partial<Draft> | null;

    return (
        Number.isInteger(draft?.person) &&
        Number.isInteger(draft?.number) &&
        Number.isInteger(draft?.start) &&
        typeof draft?.text === 'string' &&
        (draft.seen === undefined || Number.isInteger(draft.seen.revision)) &&
        (draft.failed === undefined || Number.isInteger(draft.failed.revision))
    );
}

function kept({ person, number, start, text, seen, failed }: Draft): Draft {
    const own = seen && { revision: seen.revision, text_version: seen.text_version, card_version: seen.card_version };

    return { person, number, start, text, seen: own, failed };
}

keepsUnsaved('replies', {
    kept: () => [...drafts, ...spare].map(kept),
    find: (items) => {
        for (const reply of items.filter(isDraft)) {
            if (drafts.some((draft) => sameReply(draft, reply))) spare = [...spare, reply];
            else {
                drafts = [...drafts, reply];
                found = [...found, reply];
            }
        }
        changed();
    },
    forget: () => {
        drafts = [];
        spare = [];
        changed();
    },
});

function sameRequest(draft: Draft, row: InboxRow) {
    return draft.number === row.number && draft.start === row.start_revision;
}

async function recorded(draft: Draft, attempt: Attempt) {
    const log = await historyOf(draft.number, AbortSignal.timeout(15000));
    if (!log.ok || log.body?.person !== draft.person) return undefined;
    return log.body.requests.some(
        (event) =>
            event.author === draft.person &&
            event.recipient === draft.person &&
            event.action === 'replied' &&
            event.reply_to_revision === attempt.revision &&
            event.reply === draft.text &&
            event.text_version === attempt.text_version &&
            event.card_version === attempt.card_version,
    );
}

export function useReply(
    person: number,
    row: InboxRow | null | undefined,
    note: Page | null | undefined,
    refresh: (sent: boolean) => void,
    rows?: InboxRow[],
    waiting = false,
) {
    const all = useSyncExternalStore(subscribe, () => drafts);
    const [open, setOpen] = useState<string>();
    const [receipt, setReceipt] = useState<{ number: number; revision: number }>();
    const mine = all.filter((d) => d.person === person);
    const closed = mine.filter(
        (d) =>
            !d.pending &&
            (!d.seen ||
                (rows
                    ? !rows.some((r) => sameRequest(d, r))
                    : note?.number === d.number && (!row || !sameRequest(d, row))) ||
                (note?.number === d.number && !note.can_write)),
    );
    async function check(draft: Draft) {
        if (!draft.failed) return;
        const sent = await recorded(draft, draft.failed);
        if (!drafts.includes(draft) || sent === undefined) return;
        replace(draft, sent ? undefined : { ...draft, failed: undefined });
        if (sent) setReceipt({ number: draft.number, revision: draft.failed.revision + 1 });
    }
    useEffect(() => {
        for (const draft of all) {
            if (draft.person !== person) replace(draft);
            else if (draft.seen && closed.includes(draft)) {
                const detached = { ...draft, seen: undefined };
                replace(draft, detached);
                void check(detached);
            }
        }
    }, [all, person, closed]);
    const draft = mine.find((d) => row && sameRequest(d, row) && d.seen);
    const key = row ? person + '-' + row.number + '-' + row.start_revision : undefined;
    const composing = !!key && key === open;
    useEffect(() => {
        if (key !== open) setOpen(undefined);
    }, [key, open]);
    const common = {
        editor: undefined,
        readonly: false,
        closed: closed.filter((d) => rows || d.number === note?.number),
        check,
        discard: (d: Draft) => replace(d),
        receipt,
    };
    if (!row || note?.number !== row.number || row.sender.id === person || row.start_revision === null) {
        return common;
    }
    if (!note.can_write) return { ...common, readonly: true };
    const { number, revision, proposal, message } = row;
    const seen = { message, proposal, revision, text_version: note.text_version, card_version: note.card.version };
    const original = { ...seen, ...draft?.seen };
    const noteChanged = original.text_version !== seen.text_version || original.card_version !== seen.card_version;
    const changed =
        noteChanged || original.revision !== revision || original.message !== message || original.proposal !== proposal;
    const current = draft ?? { person, number, start: row.start_revision, text: '', seen };
    async function submit() {
        if (!draft || draft.pending || !drafts.includes(draft) || waiting) return;
        const { text_version, card_version } = seen;
        const attempt = { revision, text_version, card_version };
        const pending = { ...draft, pending: true, failed: attempt };
        replace(draft, pending);
        const reply = draft.text;
        const result = await send(
            'post',
            `/inbox/${number}/reply`,
            { person, revision, proposal, text_version, card_version, reply },
            {},
            AbortSignal.timeout(15000),
        );
        router.clearHistory();
        const uncertain = result.status === 0 || result.status === 409 || result.status >= 500;
        const sent = result.ok || (uncertain && (await recorded(draft, attempt)));
        if (!drafts.includes(pending)) return;
        const denied = result.status === 403 || result.status === 404;
        replace(pending, sent ? undefined : { ...draft, failed: denied ? undefined : attempt });
        if (sent) {
            setOpen(undefined);
            setReceipt({ number, revision: revision + 1 });
        }
        refresh(!!sent);
    }
    return {
        ...common,
        editor: {
            key,
            row,
            original,
            changed,
            composing,
            noteChanged,
            waiting,
            place: rows ? 'inbox' : 'note',
            draft: current.text,
            failed:
                !draft?.pending &&
                draft?.failed?.revision === revision &&
                draft.failed.text_version === seen.text_version &&
                draft.failed.card_version === seen.card_version,
            busy: draft?.pending,
            start: () => {
                setOpen(key);
                setReceipt(undefined);
            },
            edit: (text: string) => replace(draft, text ? { ...current, text, failed: undefined } : undefined),
            cancel: (discard = false) => {
                setOpen(undefined);
                if (discard) replace(draft);
            },
            send: submit,
        },
    };
}

export type ReplyState = ReturnType<typeof useReply>;
export type ReplyEditor = NonNullable<ReplyState['editor']>;
