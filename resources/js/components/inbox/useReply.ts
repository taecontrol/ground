import { router } from '@inertiajs/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { send } from '@/lib/api';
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

type Seen = Pick<InboxRow, 'message' | 'proposal' | 'revision'> & { text_version: number; card_version: number };
type Draft = {
    person: number;
    number: number;
    start: number;
    text: string;
    seen?: Seen;
    pending?: boolean;
    failed?: Seen;
};
type Page = Pick<ShownNote, 'can_write' | 'text_version' | 'card' | 'number'>;

let drafts: Draft[] = [];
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
    listeners.forEach((listener) => listener());
}

function sameRequest(draft: Draft, row: InboxRow) {
    return draft.number === row.number && draft.start === row.start_revision;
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
    useEffect(() => {
        for (const draft of all) {
            if (draft.person !== person) replace(draft);
            else if (draft.seen && closed.includes(draft)) replace(draft, { ...draft, seen: undefined });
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
        discard: (d: Draft) => replace(d),
        receipt,
    };
    if (!row || note?.number !== row.number || row.sender.id === person || (!row.explicit && !row.message)) {
        return common;
    }
    if (!note.can_write) return { ...common, readonly: true };
    const { number, revision, proposal, message } = row;
    const seen = { message, proposal, revision, text_version: note.text_version, card_version: note.card.version };
    const original = draft?.seen ?? seen;
    const noteChanged = original.text_version !== seen.text_version || original.card_version !== seen.card_version;
    const changed =
        noteChanged || original.revision !== revision || original.message !== message || original.proposal !== proposal;
    const current = draft ?? { person, number, start: row.start_revision, text: '', seen };
    async function submit() {
        if (!draft || draft.pending || !drafts.includes(draft) || waiting) return;
        const pending = { ...draft, pending: true };
        replace(draft, pending);
        const { text_version, card_version } = seen;
        const reply = draft.text;
        const result = await send(
            'post',
            `/inbox/${number}/reply`,
            { person, revision, proposal, text_version, card_version, reply },
            {},
            AbortSignal.timeout(15000),
        );
        router.clearHistory();
        let sent = result.ok;
        if (!sent && (result.status === 0 || result.status === 409 || result.status >= 500)) {
            const log = await historyOf(number, AbortSignal.timeout(15000));
            sent = !!(
                log.ok &&
                log.body?.person === person &&
                log.body.requests.some(
                    (event) =>
                        event.author === person &&
                        event.recipient === person &&
                        event.action === 'replied' &&
                        event.reply_to_revision === revision &&
                        event.reply === reply &&
                        event.text_version === text_version &&
                        event.card_version === card_version,
                )
            );
        }
        if (!drafts.includes(pending)) return;
        replace(pending, sent ? undefined : { ...draft, failed: seen });
        if (sent) {
            setOpen(undefined);
            setReceipt({ number, revision: revision + 1 });
        }
        refresh(sent);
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
            version: seen.text_version + '-' + seen.card_version,
            place: rows ? 'inbox' : 'note',
            draft: current.text,
            failed:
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
