import { router, usePage } from '@inertiajs/react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { change, refresh, sendFile, type Problem } from '@/lib/api';
import type { NoteFile, SharedProps } from '@/types';

const LARGEST_FILE_BYTES = 25 * 1024 * 1024;

export const fits = (file: File) => file.size <= LARGEST_FILE_BYTES;

export interface Upload {
    id: string;
    file: File;
    state: 'waiting' | 'sending' | 'too_large' | 'failed';
    sent: number;
}

export interface Said {
    what: 'fileAttached' | 'fileRemoved' | 'fileRefused';
    name: string;
}

export interface Shelf {
    uploads: Upload[];
    landed: Record<string, string>;
    removing: string[];
    focus: string | null;
    said: Said | null;
}

const EMPTY: Shelf = { uploads: [], landed: {}, removing: [], focus: null, said: null };

const shelves = new Map<number, Shelf>();
const listeners = new Set<() => void>();
let sequence = 0;
let owner: number | null = null;

const sending = () => [...shelves.values()].some((shelf) => shelf.uploads.some((upload) => upload.state === 'sending'));

function warnBeforeUnload(event: BeforeUnloadEvent) {
    if (sending()) {
        event.preventDefault();
    }
}

const shelf = (number: number) => shelves.get(number) ?? EMPTY;

function put(number: number, change: Partial<Shelf>) {
    shelves.set(number, { ...shelf(number), ...change });
    for (const listener of listeners) {
        listener();
    }
}

function putUpload(number: number, id: string, change: Partial<Upload>) {
    put(number, {
        uploads: shelf(number).uploads.map((upload) => (upload.id === id ? { ...upload, ...change } : upload)),
    });
}

router.on('navigate', (event) => {
    const person = (event.detail.page.props as Partial<SharedProps>).person?.id ?? null;
    if (person !== owner) {
        shelves.clear();
    }
});

export function useShelf(number: number | null): Shelf {
    const person = usePage<SharedProps>().props.person?.id ?? null;

    useLayoutEffect(() => {
        owner = person;
    }, [person]);

    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => (number === null ? EMPTY : shelf(number)),
    );
}

export function add(number: number, files: File[], focus: boolean) {
    const uploads = files.map((file): Upload => {
        sequence += 1;
        return {
            id: `upload-${sequence}`,
            file,
            state: fits(file) ? 'waiting' : 'too_large',
            sent: 0,
        };
    });
    if (uploads.length === 0) {
        return;
    }
    const refused = uploads.find((upload) => upload.state === 'too_large');
    put(number, {
        uploads: [...shelf(number).uploads, ...uploads],
        focus: focus ? uploads[0].id : shelf(number).focus,
        said: refused ? { what: 'fileRefused', name: refused.file.name } : shelf(number).said,
    });
    sendNext(number);
}

export function focused(number: number) {
    put(number, { focus: null });
}

export function retry(number: number, id: string) {
    putUpload(number, id, { state: 'waiting', sent: 0 });
    sendNext(number);
}

export function dismiss(number: number, id: string) {
    put(number, { uploads: shelf(number).uploads.filter((upload) => upload.id !== id) });
}

export async function remove(number: number, file: NoteFile): Promise<Problem | null> {
    put(number, { removing: [...shelf(number).removing, file.id] });
    const reply = await change(
        'delete',
        `/notes/${number}/attachments/${file.id}?revision=${file.revision}`,
        undefined,
        ['note', 'notes', 'space'],
    );
    const now = shelf(number);
    put(number, {
        removing: now.removing.filter((id) => id !== file.id),
        said: reply.problem ? now.said : { what: 'fileRemoved', name: file.name },
    });

    return reply.problem;
}

function sendNext(number: number) {
    const { uploads } = shelf(number);
    const next = uploads.find((upload) => upload.state === 'waiting');
    if (next && !uploads.some((upload) => upload.state === 'sending')) {
        void deliver(number, next);
    }
}

async function deliver(number: number, { id, file }: Upload) {
    window.addEventListener('beforeunload', warnBeforeUnload);
    putUpload(number, id, { state: 'sending' });
    const reply = await sendFile<NoteFile>(`/notes/${number}/attachments`, file, (sent) =>
        putUpload(number, id, { sent }),
    );
    if (reply.ok && reply.body) {
        const kept = reply.body;
        put(number, { landed: { ...shelf(number).landed, [kept.id]: id } });
        putUpload(number, id, { sent: 1 });
        router.clearHistory();
        await refresh(['note', 'notes', 'space']);
        put(number, {
            uploads: shelf(number).uploads.filter((upload) => upload.id !== id),
            said: { what: 'fileAttached', name: kept.name },
        });
    } else {
        putUpload(number, id, { state: reply.status === 413 || reply.status === 422 ? 'too_large' : 'failed' });
    }
    sendNext(number);
}
