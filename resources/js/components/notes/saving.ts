import { useSyncExternalStore } from 'react';
import { send } from '@/lib/api';
import { keepsUnsaved, writeUnsaved } from '@/lib/unsaved';
import type { NoteWriter, SavedNote, ShownNote } from '@/types';

export interface Text {
    title: string;
    body: string;
    tags: string[];
}

export function noteTitle(value: string): string {
    return value.replace(/\p{Cc}+/gu, ' ');
}

export type Saving = 'idle' | 'pending' | 'retrying' | 'refused' | 'too_long';

export type Basis = Pick<SavedNote, 'title' | 'body' | 'tags' | 'by' | 'at' | 'text_version'>;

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

export interface Start {
    opening: string;
    text: Text;
    seen: number;
    basis: Basis | null;
    from: string | null;
}

export type FoundNote = Pick<Session, 'opening' | 'space' | 'number' | 'seen' | 'sending'> & { text: Text };

const IDLE_MS = 900;
const RETRY_MS = 2500;
const KEEP_MS = 1000;

const sessions = new Map<string, Session>();
const latest = new Map<number, Basis>();
const timers = new Map<string, number>();
const pendingBodies = new Map<string, () => string>();
const listeners = new Set<() => void>();
let keeping: number | undefined;
let failing: number[] = [];
let found: FoundNote[] = [];

const EMPTY: Text = { title: '', body: '', tags: [] };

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

function newest(text: Basis & { number: number }): Basis {
    const known = latest.get(text.number);
    if (known && known.text_version >= text.text_version) {
        return known;
    }
    latest.set(text.number, text);
    return text;
}

export const same = (a: Text, b: Text) =>
    a.title === b.title &&
    a.body === b.body &&
    a.tags.length === b.tags.length &&
    a.tags.every((tag, place) => tag === b.tags[place]);

const blank = (text: Text) => !text.title.trim() && !text.body.trim();

const waiting = (session: Session) =>
    !same(session.draft, session.acked) && !(session.number === null && blank(session.draft));

const unsaved = (session: Session) =>
    session.sending !== null || pendingBodies.has(session.opening) || waiting(session);

const troubled = (session: Session) => session.saving !== 'idle' && session.saving !== 'pending';

function materialize(opening: string): Session | undefined {
    const session = sessions.get(opening);
    const read = pendingBodies.get(opening);
    if (!session || !read) {
        return session;
    }
    pendingBodies.delete(opening);
    const body = read().replaceAll('\0', '');
    if (body === session.draft.body) {
        return session;
    }
    const next = { ...session, draft: { ...session.draft, body } };
    sessions.set(opening, next);
    return next;
}

export function flushBody(opening: string) {
    if (pendingBodies.has(opening)) {
        materialize(opening);
        notify();
    }
}

function notify() {
    const now = [...sessions.values()]
        .filter((session) => session.number !== null && troubled(session))
        .map((session) => session.number as number);
    if (now.join() !== failing.join()) {
        failing = now;
    }
    writeUnsaved();
    for (const listener of listeners) {
        listener();
    }
}

function when(settled: () => boolean): Promise<void> {
    return new Promise((resolve) => {
        const check = () => {
            if (settled()) {
                listeners.delete(check);
                resolve();
            }
        };
        listeners.add(check);
        check();
    });
}

function patch(opening: string, change: Partial<Session>) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    const next = { ...session, ...change };
    if (next.released && !unsaved(next)) {
        sessions.delete(opening);
        pendingBodies.delete(opening);
    } else {
        sessions.set(opening, next);
    }
    notify();
}

function materializeAll() {
    for (const opening of pendingBodies.keys()) {
        materialize(opening);
    }
}

function warnBeforeUnload(event: BeforeUnloadEvent) {
    materializeAll();
    if ([...sessions.values()].some(unsaved)) {
        event.preventDefault();
    }
}

export type NoteText = Basis & Pick<ShownNote, 'number' | 'citations'>;

export function resume(note: NoteText | null): Start {
    if (note === null) {
        return { opening: uuid(), text: EMPTY, seen: 0, basis: null, from: null };
    }
    const basis = newest(note);
    const found = [...sessions.values()].find((session) => session.number === note.number);
    const live = found ? materialize(found.opening) : undefined;
    if (live) {
        return { opening: uuid(), text: live.draft, seen: live.seen, basis: live.last ?? basis, from: live.opening };
    }

    return {
        opening: uuid(),
        text: { title: basis.title, body: basis.body, tags: basis.tags },
        seen: basis.text_version,
        basis,
        from: null,
    };
}

export function begin(start: Start, space: string, number: number | null) {
    window.addEventListener('beforeunload', warnBeforeUnload);
    const { opening } = start;
    if (sessions.has(opening)) {
        patch(opening, { released: false });
        return;
    }
    const earlier = start.from === null ? undefined : materialize(start.from);
    if (earlier) {
        window.clearTimeout(timers.get(earlier.opening));
        sessions.delete(earlier.opening);
        pendingBodies.delete(earlier.opening);
    }
    const draft = start.text;
    sessions.set(opening, {
        opening,
        space,
        number,
        seen: start.seen,
        acked: earlier?.acked ?? draft,
        draft,
        sending: null,
        saving: 'idle',
        also: earlier?.also ?? [],
        last: null,
        released: false,
    });
    notify();
    if (earlier?.sending) {
        void deliver(opening, earlier.sending);
    } else if (earlier) {
        edit(opening, {});
    }
}

export function edit(opening: string, change: Partial<Text>) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    if (change.body !== undefined) {
        pendingBodies.delete(opening);
    }
    const typed = { ...session.draft, ...change };
    const draft = { ...typed, body: typed.body.replaceAll('\0', '') };
    if (session.sending) {
        patch(opening, { draft });
        return;
    }
    window.clearTimeout(timers.get(opening));
    const next = { ...session, draft };
    const dirty = pendingBodies.has(opening) || waiting(next);
    patch(opening, { draft, saving: dirty ? 'pending' : 'idle' });
    if (dirty) {
        timers.set(
            opening,
            window.setTimeout(() => push(opening), IDLE_MS),
        );
    }
}

export function touchBody(opening: string, read: () => string) {
    const session = sessions.get(opening);
    if (!session) {
        return;
    }
    pendingBodies.set(opening, read);
    keeping ??= window.setTimeout(() => {
        keeping = undefined;
        writeUnsaved(true);
    }, KEEP_MS);
    if (session.sending) {
        return;
    }
    window.clearTimeout(timers.get(opening));
    timers.set(
        opening,
        window.setTimeout(() => push(opening), IDLE_MS),
    );
    if (session.saving !== 'pending') {
        patch(opening, { saving: 'pending' });
    }
}

function push(opening: string) {
    window.clearTimeout(timers.get(opening));
    const session = materialize(opening);
    if (!session || session.sending) {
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
    if (reply.ok && reply.body) {
        newest(reply.body);
    }
    const now = materialize(opening);
    if (!now) {
        return;
    }
    if (reply.ok && reply.body) {
        const ack = reply.body;
        const also = ack.new_version
            ? []
            : now.also.filter((writer) => !ack.also_changed_by.some((more) => more.name === writer.name));
        const next = { ...now, number: ack.number, sending: null, acked: text };
        patch(opening, {
            sending: null,
            number: ack.number,
            seen: ack.text_version,
            acked: text,
            also: [...also, ...ack.also_changed_by],
            last: ack,
            saving: waiting(next) ? 'pending' : 'idle',
        });
        push(opening);
        return;
    }
    if (reply.status === 0 || reply.status === 408 || reply.status === 429 || reply.status >= 500) {
        patch(opening, { saving: 'retrying' });
        timers.set(
            opening,
            window.setTimeout(() => retrySave(opening), RETRY_MS),
        );
        return;
    }
    if (!same(now.draft, text)) {
        patch(opening, { sending: null, saving: 'pending' });
        push(opening);
        return;
    }
    patch(opening, { sending: null, saving: reply.status === 422 ? 'too_long' : 'refused' });
}

export function retrySave(opening: string) {
    const session = sessions.get(opening);
    if (!session) return;
    if (session.saving === 'retrying' && session.sending && timers.has(opening)) {
        window.clearTimeout(timers.get(opening));
        timers.delete(opening);
        void deliver(opening, session.sending);
    } else if (session.saving === 'refused') {
        push(opening);
    }
}

export async function numbered(opening: string): Promise<number | null> {
    const starting = materialize(opening);
    if (starting && starting.number === null && !starting.sending) {
        window.clearTimeout(timers.get(opening));
        void deliver(opening, { request: uuid(), text: starting.draft });
    }
    await when(() => {
        const session = sessions.get(opening);
        return !session || session.number !== null || !session.sending;
    });

    return sessions.get(opening)?.number ?? null;
}

export async function saveFound({ opening, space, number, seen, sending, text }: FoundNote): Promise<number | null> {
    if (!sessions.has(opening)) {
        window.addEventListener('beforeunload', warnBeforeUnload);
        sessions.set(opening, {
            opening,
            space,
            number,
            seen,
            acked: EMPTY,
            draft: text,
            sending: null,
            saving: 'pending',
            also: [],
            last: null,
            released: false,
        });
        void deliver(opening, sending ?? { request: uuid(), text });
    }
    await when(() => ['idle', 'refused', 'too_long', undefined].includes(sessions.get(opening)?.saving));
    const session = sessions.get(opening);
    if (!session || session.saving === 'idle') {
        return session?.number ?? number;
    }
    sessions.delete(opening);
    found = found.map((note) =>
        note.opening === opening ? { ...note, number: session.number, seen: session.seen, sending: null } : note,
    );
    notify();

    return null;
}

export function settleFound(opening: string) {
    found = found.filter((note) => note.opening !== opening);
    notify();
}

export function discardFound(opening: string) {
    window.clearTimeout(timers.get(opening));
    sessions.delete(opening);
    settleFound(opening);
}

export function listening(session: Session | undefined): session is Session {
    return session !== undefined && session.saving === 'idle' && !unsaved(session);
}

export function hear(opening: string, note: NoteText, apply: () => void): boolean {
    newest(note);
    const session = sessions.get(opening);
    if (!listening(session) || session.number !== note.number || note.text_version <= session.seen) {
        return false;
    }
    apply();
    const text = { title: note.title, body: note.body, tags: note.tags };
    patch(opening, { seen: note.text_version, acked: text, draft: text });
    return true;
}

export async function flushNote(opening: string, before: 'history' | 'card'): Promise<boolean> {
    const session = sessions.get(opening);
    if (!session) return false;
    await saveNow(session.space, session.number ?? undefined, before);

    return (
        sessions.has(opening) &&
        [...sessions.values()].every((other) => other.number !== session.number || listening(other))
    );
}

export function restore(opening: string, note: ShownNote, current: Basis, target: Text) {
    const { title, body, tags } = target;
    const text = { title, body, tags };
    begin({ opening, text, seen: current.text_version, basis: current, from: null }, note.space, note.number);
    void deliver(opening, { request: uuid(), text });
}

export function release(opening: string) {
    const session = materialize(opening);
    if (!session) {
        return;
    }
    if (!session.sending && session.saving === 'pending') {
        push(opening);
    }
    if (session.number !== null && (session.last || unsaved(session))) {
        void send('delete', `/notes/${session.number}/openings/${opening}`);
    }
    patch(opening, { released: true });
}

function localDraft(number?: number) {
    return [...sessions.values()].find((session) => session.number === number && unsaved(session))?.draft;
}

export function saved(number: number): boolean {
    return !localDraft(number);
}

export function saveNow(space: string, number?: number, before?: 'history' | 'card'): Promise<void> {
    const matches = (session: Session) =>
        session.space === space && (number === undefined || session.number === number);
    for (const session of sessions.values()) {
        if (!matches(session) || session.sending) {
            continue;
        }
        if (session.saving === 'pending' || (before !== 'history' && session.saving === 'retrying')) {
            push(session.opening);
        }
    }
    const pending = (session: Session) =>
        matches(session) &&
        (session.saving === 'pending' || (before !== 'history' && session.saving === 'retrying')) &&
        unsaved(session);
    return when(() => ![...sessions.values()].some(pending));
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

export function useLocalDraft(number?: number) {
    return useSyncExternalStore(
        subscribe,
        () => localDraft(number),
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

export function useFoundNotes(): FoundNote[] {
    return useSyncExternalStore(
        subscribe,
        () => found,
        () => found,
    );
}

function isText(text: Partial<Text> | null | undefined): text is Text {
    return (
        typeof text?.title === 'string' &&
        typeof text.body === 'string' &&
        Array.isArray(text.tags) &&
        text.tags.every((tag) => typeof tag === 'string')
    );
}

function isFoundNote(item: unknown): item is FoundNote {
    const note = item as Partial<FoundNote> | null;

    return (
        typeof note?.opening === 'string' &&
        typeof note.space === 'string' &&
        (note.number === null || Number.isInteger(note.number)) &&
        Number.isInteger(note.seen) &&
        isText(note.text) &&
        (note.sending === null || (typeof note.sending?.request === 'string' && isText(note.sending.text)))
    );
}

keepsUnsaved('notes', {
    kept: (leaving) => {
        if (leaving) materializeAll();
        const open = [...sessions.values()].filter((session) => session.sending !== null || waiting(session));

        return [
            ...found.filter((note) => !sessions.has(note.opening)),
            ...open.map(({ opening, space, number, seen, sending, draft }): FoundNote => ({
                opening,
                space,
                number,
                seen,
                sending,
                text: draft,
            })),
        ];
    },
    find: (items) => {
        found = [...found, ...items.filter(isFoundNote)];
        notify();
    },
    forget: () => {
        timers.forEach((timer) => window.clearTimeout(timer));
        sessions.clear();
        pendingBodies.clear();
        found = [];
        notify();
    },
});
