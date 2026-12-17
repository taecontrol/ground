import { router, usePage } from '@inertiajs/react';
import type { SharedProps } from '@/types';

const DIALOG = /^\/spaces(\/(new|unattended|deleted(\/[^/]+)?))?$/;
const SPACE = /^\/spaces\/([^/]+)/;

interface Visited {
    entries(): NavigationHistoryEntry[];
    currentEntry: NavigationHistoryEntry | null;
}

function earlier(): string[] {
    const held = (window as { navigation?: Visited }).navigation;
    const before = held?.entries().slice(0, Math.max(held.currentEntry?.index ?? 0, 0)) ?? [];

    return before.reverse().map((entry) => (entry.url ? new URL(entry.url).pathname : ''));
}

function replace(url: string): void {
    router.visit(url, { replace: true, preserveScroll: true, preserveState: true });
}

export function openOver(url: string): void {
    router.visit(url, { preserveScroll: true, preserveState: true });
}

export function stepBack(...parents: [string, ...string[]]): void {
    if (parents.includes(earlier()[0])) {
        window.history.back();
    } else {
        replace(parents[0]);
    }
}

export function closePanels(space: string): void {
    const paths = earlier();
    const steps = paths.findIndex((path) => !path.startsWith(`${space}/`));
    if (paths[steps] === space) {
        window.history.go(-steps - 1);
    } else {
        replace(space);
    }
}

export function useCloseDialogs(found: { id: string }[] = []): () => void {
    const own = usePage<SharedProps>().props.spaces ?? [];

    return () => {
        const paths = earlier();
        const steps = paths.findIndex((path) => !DIALOG.test(path));
        const space = SPACE.exec(paths[steps] ?? '')?.[1];
        if (steps >= 0 && (!space || [...own, ...found].some((reachable) => reachable.id === space))) {
            window.history.go(-steps - 1);
        } else {
            replace('/');
        }
    };
}
