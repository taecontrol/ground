import { useSyncExternalStore } from 'react';
import { send } from '@/lib/api';
import type { NoteWriter, SavedNote, ShownNote } from '@/types';

export interface Text {
    title: string;
    body: string;
}

export type Saving = 'idle' | 'pending' | 'retrying' | 'refused' | 'too_long';

export type Basis = Pick<SavedNote, 'title' | 'body' | 'by' | 'at' | 'text_version'>;

export interface Session {
    key: string;
    opening: string;
    space: string;
    number: number | null;
    seen: number;
    acked: Text;
    draft: Text;
    sending: { request: string; text: Text } | null;
    saving: Saving;
    also: NoteWriter[];
    last: SavedNote | null;
    released: boolean;
}

export interface Start {
    key: string;
    text: Text;
    seen: number;
    basis: Basis | null;
}

const IDLE_MS = 900;
const RETRY_MS = 2500;

const sessions = new Map<string, Session>();
const latest = new Map<number, SavedNote>();
const timers = new Map<string, number>();
const listeners = new Set<() => void>();
let failing: number[] = [];

export function uuid(): string {
    if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const same = (a: Text, b: Text) => a.title === b.title && a.body === b.body;

const blank = (text: Text) => !text.title.trim() && !text.body.trim();

const waiting = (session: Session) =>
    !same(session.draft, session.acked) && !(session.number === null && blank(session.draft));

const unsaved = (session: Session) => session.sending !== null || waiting(session);

const troubled = (session: Session) => session.saving !== 'idle' && session.saving !== 'pending';

function notify() {
    const now = [...sessions.values()]
        .filter((session) => session.number !== null && troubled(session))
        .map((session) => session.number as number);
    if (now.join() !== failing.join()) {
        failing = now;
    }
    for (const listener of listeners) {
        listener();
    }
}

function patch(key: string, change: Partial<Session>) {
    const session = sessions.get(key);
    if (!session) {
        return;
    }
    const next = { ...session, ...change };
    if (next.released && !unsaved(next)) {
        sessions.delete(key);
    } else {
        sessions.set(key, next);
    }
    notify();
}

function warnBeforeUnload(event: BeforeUnloadEvent) {
    if ([...sessions.values()].some(unsaved)) {
        event.preventDefault();
    }
}

export function resume(note: ShownNote | null): Start {
    if (note === null) {
        return { key: uuid(), text: { title: '', body: '' }, seen: 0, basis: null };
    }
    const known = latest.get(note.number);
    const basis = known && known.text_version > note.text_version ? known : note;
    const live = [...sessions.values()].find((session) => session.number === note.number);
    if (live) {
        return { key: live.key, text: live.draft, seen: live.seen, basis: live.last ?? basis };
    }

    return {
        key: uuid(),
        text: { title: basis.title, body: basis.body },
        seen: basis.text_version,
        basis,
    };
}

export function begin(key: string, space: string, number: number | null, seen: number, baseline: Text) {
    window.addEventListener('beforeunload', warnBeforeUnload);
    if (sessions.has(key)) {
        patch(key, { released: false });
        return;
    }
    sessions.set(key, {
        key,
        opening: uuid(),
        space,
        number,
        seen,
        acked: baseline,
        draft: baseline,
        sending: null,
        saving: 'idle',
        also: [],
        last: null,
        released: false,
    });
    notify();
}

export function edit(key: string, typed: Text) {
    const session = sessions.get(key);
    if (!session) {
        return;
    }
    const draft = { title: typed.title, body: typed.body.replaceAll('\0', '') };
    if (session.sending) {
        patch(key, { draft });
        return;
    }
    window.clearTimeout(timers.get(key));
    const next = { ...session, draft };
    patch(key, { draft, saving: waiting(next) ? 'pending' : 'idle' });
    if (waiting(next)) {
        timers.set(
            key,
            window.setTimeout(() => push(key), IDLE_MS),
        );
    }
}

function push(key: string) {
    window.clearTimeout(timers.get(key));
    const session = sessions.get(key);
    if (!session || session.sending) {
        return;
    }
    if (!waiting(session)) {
        patch(key, { saving: 'idle' });
        return;
    }
    void deliver(key, { request: uuid(), text: session.draft });
}

async function deliver(key: string, sending: { request: string; text: Text }) {
    const session = sessions.get(key);
    if (!session) {
        return;
    }
    patch(key, { sending, saving: session.saving === 'retrying' ? 'retrying' : 'pending' });
    const { request, text } = sending;
    const { opening } = session;
    const reply =
        session.number === null
            ? await send<SavedNote>('post', `/spaces/${session.space}/notes`, { opening, request, ...text })
            : await send<SavedNote>('put', `/notes/${session.number}`, {
                  opening,
                  request,
                  seen_text: session.seen,
                  ...text,
              });
    const now = sessions.get(key);
    if (!now) {
        return;
    }
    if (reply.ok && reply.body) {
        const ack = reply.body;
        const known = latest.get(ack.number);
        if (!known || known.text_version <= ack.text_version) {
            latest.set(ack.number, ack);
        }
        const also = ack.new_version
            ? []
            : now.also.filter((writer) => !ack.also_changed_by.some((more) => more.name === writer.name));
        patch(key, {
            sending: null,
            number: ack.number,
            seen: ack.text_version,
            acked: text,
            also: [...also, ...ack.also_changed_by],
            last: ack,
            saving: 'idle',
        });
        push(key);
        return;
    }
    if (reply.status === 0 || reply.status === 408 || reply.status === 429 || reply.status >= 500) {
        patch(key, { saving: 'retrying' });
        timers.set(
            key,
            window.setTimeout(() => void deliver(key, sending), RETRY_MS),
        );
        return;
    }
    patch(key, { sending: null, saving: reply.status === 422 ? 'too_long' : 'refused' });
}

export function release(key: string) {
    const session = sessions.get(key);
    if (!session) {
        return;
    }
    if (!session.sending && session.saving === 'pending') {
        push(key);
    }
    patch(key, { released: true, opening: uuid() });
}

export function saveNow(space: string): Promise<void> {
    const pending = (session: Session) => session.space === space && session.saving === 'pending' && unsaved(session);
    for (const session of sessions.values()) {
        if (pending(session) && !session.sending) {
            push(session.key);
        }
    }
    return new Promise((resolve) => {
        const check = () => {
            if (![...sessions.values()].some(pending)) {
                listeners.delete(check);
                resolve();
            }
        };
        listeners.add(check);
        check();
    });
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useSession(key: string): Session | undefined {
    return useSyncExternalStore(
        subscribe,
        () => sessions.get(key),
        () => undefined,
    );
}

export function useFailing(): number[] {
    return useSyncExternalStore(
        subscribe,
        () => failing,
        () => failing,
    );
}
