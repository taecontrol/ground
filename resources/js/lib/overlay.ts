import { router } from '@inertiajs/react';

const TRAIL = 'ground.trail';
const NOTE = 'ground.note';

let trail: string[] | null = null;

function kept(): string[] {
    if (trail === null) {
        trail = cameByHistory() ? stored() : [];
    }
    while (trail.length > 0 && trail[trail.length - 1] !== window.location.pathname) {
        trail.pop();
    }

    return trail;
}

function cameByHistory(): boolean {
    const [arrival] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];

    return arrival?.type === 'reload' || arrival?.type === 'back_forward';
}

function stored(): string[] {
    try {
        const value: unknown = JSON.parse(sessionStorage.getItem(TRAIL) ?? '[]');

        return Array.isArray(value) && value.every((url) => typeof url === 'string') ? value : [];
    } catch {
        return [];
    }
}

function keep(urls: string[]): void {
    trail = urls;
    sessionStorage.setItem(TRAIL, JSON.stringify(urls));
}

export function openOver(url: string): void {
    keep([...kept(), url]);
    router.visit(url, { preserveScroll: true, preserveState: true });
}

export function stepBack(fallback: string): void {
    const urls = kept();
    if (urls.length > 0) {
        keep(urls.slice(0, -1));
        window.history.back();
    } else {
        router.visit(fallback, { replace: true, preserveScroll: true, preserveState: true });
    }
}

export function closeOver(fallback: string): void {
    const steps = kept().length;
    if (steps > 0) {
        keep([]);
        window.history.go(-steps);
    } else {
        router.visit(fallback, { replace: true, preserveScroll: true, preserveState: true });
    }
}

export function leaveNote(text: string): void {
    sessionStorage.setItem(NOTE, text);
}

export function takeNote(): string | null {
    const note = sessionStorage.getItem(NOTE);
    sessionStorage.removeItem(NOTE);
    return note;
}
