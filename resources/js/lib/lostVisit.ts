import { router } from '@inertiajs/react';
import { useEffect, useSyncExternalStore } from 'react';

interface LostVisit {
    over: Element;
    offline: boolean;
    retry?: () => void;
}

let lost: LostVisit | null = null;
const listeners = new Set<() => void>();

function tell(next: LostVisit | null) {
    if (next === lost) return;
    lost = next;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const topmost = () => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;

export function loseScreen(retry: () => void, offline: boolean) {
    tell({ over: topmost(), offline, retry });
}

export function screenFound() {
    if (lost?.retry) tell(null);
}

export function useLost(): LostVisit | null {
    return useSyncExternalStore(
        subscribe,
        () => lost,
        () => null,
    );
}

export function useLostVisit(): LostVisit | null {
    useEffect(() => {
        let asked = false;
        const reconnect = () => {
            asked = false;
            if (lost?.retry) lost.retry();
            else tell(null);
        };
        const comeBack = () => {
            if (!document.hidden) lost?.retry?.();
        };
        const stops = [
            router.on('before', (event) => {
                const { visit } = event.detail;
                if (!event.defaultPrevented && visit.method === 'get' && !visit.async && !visit.prefetch) {
                    asked = true;
                    tell(null);
                }
            }),
            router.on('networkError', (event) => {
                if (asked) {
                    event.preventDefault();
                    tell({ over: topmost(), offline: true });
                }
            }),
            router.on('navigate', ({ detail: { page } }) => {
                asked = false;
                if (!page.props.provisional) tell(null);
            }),
        ];
        window.addEventListener('online', reconnect);
        document.addEventListener('visibilitychange', comeBack);
        return () => {
            stops.forEach((stop) => stop());
            window.removeEventListener('online', reconnect);
            document.removeEventListener('visibilitychange', comeBack);
        };
    }, []);

    return useLost();
}
