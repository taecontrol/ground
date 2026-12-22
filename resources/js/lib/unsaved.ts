import { forgetShared } from './shared';

interface Source {
    kept: (leaving: boolean) => unknown[];
    find: (items: unknown[]) => void;
    forget: () => void;
}

const RECORD = 'ground.unsaved.';
const HELD_MS = 300;

const sources = new Map<string, Source>();
let owner: number | null = null;
let own: string | null = null;
let written: string | null = null;

export function keepsUnsaved(kind: string, source: Source) {
    sources.set(kind, source);
}

function records(): string[] {
    try {
        return Object.keys(localStorage).filter((key) => key.startsWith(RECORD));
    } catch {
        return [];
    }
}

function gather(leaving = false): string | null {
    const kept = [...sources].map(([kind, source]) => [kind, source.kept(leaving)] as const);

    return kept.some(([, items]) => items.length > 0)
        ? JSON.stringify({ person: owner, ...Object.fromEntries(kept) })
        : null;
}

export function writeUnsaved(leaving = false): boolean {
    if (own === null) return false;
    const record = gather(leaving);
    if (record === written) return true;
    try {
        if (record === null) localStorage.removeItem(own);
        else localStorage.setItem(own, record);
    } catch {
        return false;
    }
    written = record;
    return true;
}

export function writer(): number | null {
    return owner;
}

export function hasUnsaved(): boolean {
    return gather(true) !== null || records().length > 0;
}

function forgetHere() {
    sources.forEach((source) => source.forget());
}

export function forgetUnsaved() {
    forgetHere();
    forgetShared();
    records().forEach((key) => localStorage.removeItem(key));
}

function claimRecord(): Promise<string | null> {
    const key = RECORD + crypto.randomUUID();

    return new Promise((resolve) => {
        navigator.locks
            .request(key, () => {
                resolve(key);
                return new Promise(() => {});
            })
            .catch(() => resolve(null));
    });
}

function takeRecord(key: string): Promise<void> {
    return navigator.locks
        .request(key, { signal: AbortSignal.timeout(HELD_MS) }, () => {
            const record = localStorage.getItem(key);
            const kept = parse(record);
            localStorage.removeItem(key);
            if (record === null || !kept) return;
            for (const [kind, source] of sources) {
                const items = kept[kind];
                if (Array.isArray(items)) source.find(items);
            }
            if (!writeUnsaved()) localStorage.setItem(key, record);
        })
        .catch(() => undefined);
}

function parse(record: string | null): Record<string, unknown> | null {
    try {
        return JSON.parse(record ?? 'null') as Record<string, unknown> | null;
    } catch {
        return null;
    }
}

export async function keepUnsavedOf(person: number) {
    if (owner === person) return;
    if (owner !== null) forgetHere();
    owner = person;
    if (!navigator.locks) return;
    if (own === null) {
        own = await claimRecord();
        if (own === null) return;
        document.addEventListener('visibilitychange', () => writeUnsaved(document.hidden));
        window.addEventListener('pagehide', () => writeUnsaved(true));
        window.addEventListener('storage', (event) => {
            if (event.key !== own || event.newValue !== null) return;
            forgetHere();
            window.location.reload();
        });
    }
    const others = records().filter((key) => key !== own);
    const mine = others.filter((key) => parse(localStorage.getItem(key))?.person === person);
    others.filter((key) => !mine.includes(key)).forEach((key) => localStorage.removeItem(key));
    await Promise.all(mine.map(takeRecord));
    writeUnsaved();
}
