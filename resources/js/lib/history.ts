import { router } from '@inertiajs/react';
import { useEffect } from 'react';
import { forgetSeen } from '@/lib/seen';

const SHOWN_TO = 'ground.shown-to';

export const NOBODY = 'nobody';

export function useHistoryOf(viewer: string) {
    useEffect(() => {
        const earlier = window.sessionStorage.getItem(SHOWN_TO) ?? NOBODY;
        if (earlier !== viewer) {
            if (earlier !== NOBODY) {
                router.clearHistory();
                forgetSeen();
            }
            window.sessionStorage.setItem(SHOWN_TO, viewer);
        }
    }, [viewer]);
}

interface Visited {
    entries(): NavigationHistoryEntry[];
    currentEntry: NavigationHistoryEntry | null;
}

export function earlierPaths(): string[] {
    const held = (window as { navigation?: Visited }).navigation;
    const before = held?.entries().slice(0, Math.max(held.currentEntry?.index ?? 0, 0)) ?? [];

    return before.reverse().map((entry) => (entry.url ? new URL(entry.url).pathname : ''));
}
