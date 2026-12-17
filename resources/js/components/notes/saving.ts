import { useSyncExternalStore } from 'react';
import { send } from '@/lib/api';
import type { NoteWriter, SavedNote } from '@/types';

export interface Text {
    title: string;
    body: string;
}

export type Saving = 'idle' | 'pending' | 'retrying' | 'stopped';

export interface Session {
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

const IDLE_MS = 900;
const RETRY_MS = 2500;

const sessions = new Map<string, Session>();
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

const settled = (session: Session) =>
    !unsaved(session) || session.saving === 'retrying' || session.saving === 'stopped';

function notify() {
    const now = [...sessions.values()]
        .filter((session) => session.number !== null && (session.saving === 'retrying' || session.saving === 'stopped'))
        .map((session) => session.number as number);
    if (now.join() !== failing.join()) {
        failing = now;
    }
    for (const listener of listeners) {
        listener();
    }
}

function patch(opening: string, change: Partial<Session>) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    const next = { ...session, ...change };
    if (next.released && !unsaved(next)) {
        sessions.delete(opening);
    } else {
        sessions.set(opening, next);
    }
    notify();
}

function warnBeforeUnload(event: BeforeUnloadEvent) {
    if ([...sessions.values()].some(unsaved)) {
        event.preventDefault();
    }
}

export function begin(opening: string, space: string, number: number | null, seen: number, baseline: Text) {
    if (sessions.has(opening)) {
        return;
    }
    window.addEventListener('beforeunload', warnBeforeUnload);
    sessions.set(opening, {
        opening,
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

export function edit(opening: string, draft: Text) {
    const session = sessions.get(opening);
    if (!session || session.saving === 'stopped') {
        return;
    }
    window.clearTimeout(timers.get(opening));
    const next = { ...session, draft };
    patch(opening, {
        draft,
        saving: session.sending ? session.saving : waiting(next) ? 'pending' : 'idle',
    });
    if (waiting(next) && !session.sending) {
        timers.set(
            opening,
            window.setTimeout(() => push(opening), IDLE_MS),
        );
    }
}

function push(opening: string) {
    window.clearTimeout(timers.get(opening));
    const session = sessions.get(opening);
    if (!session || session.sending || session.saving === 'stopped') {
        return;
    }
    if (!waiting(session)) {
        patch(opening, { saving: 'idle' });
        return;
    }
    void deliver(opening, { request: uuid(), text: session.draft });
}

async function deliver(opening: string, sending: { request: string; text: Text }) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    patch(opening, { sending, saving: session.saving === 'retrying' ? 'retrying' : 'pending' });
    const { request, text } = sending;
    const reply =
        session.number === null
            ? await send<SavedNote>('post', `/spaces/${session.space}/notes`, { opening, request, ...text })
            : await send<SavedNote>('put', `/notes/${session.number}`, {
                  opening,
                  request,
                  seen_text: session.seen,
                  ...text,
              });
    const now = sessions.get(opening);
    if (!now) {
        return;
    }
    if (reply.ok && reply.body) {
        const ack = reply.body;
        const also = now.also.filter((writer) => !ack.also_changed_by.some((more) => more.name === writer.name));
        patch(opening, {
            sending: null,
            number: ack.number,
            seen: ack.text_version,
            acked: { title: ack.title, body: ack.body },
            also: [...also, ...ack.also_changed_by],
            last: ack,
            saving: 'idle',
        });
        push(opening);
        return;
    }
    if (reply.status === 0 || reply.status === 408 || reply.status === 429 || reply.status >= 500) {
        patch(opening, { saving: 'retrying' });
        timers.set(
            opening,
            window.setTimeout(() => void deliver(opening, sending), RETRY_MS),
        );
        return;
    }
    patch(opening, { sending: null, saving: 'stopped' });
}

export function release(opening: string) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    if (!session.sending && waiting(session)) {
        push(opening);
    }
    patch(opening, { released: true });
}

export function saveNow(): Promise<void> {
    for (const session of sessions.values()) {
        if (!session.sending && waiting(session)) {
            push(session.opening);
        }
    }
    return new Promise((resolve) => {
        const check = () => {
            if ([...sessions.values()].every(settled)) {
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

export function useSession(opening: string): Session | undefined {
    return useSyncExternalStore(
        subscribe,
        () => sessions.get(opening),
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
