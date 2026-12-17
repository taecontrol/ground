import { router } from '@inertiajs/react';

let trail: string[] = [];

function here(): string {
    return window.location.pathname;
}

function settle(): void {
    while (trail.length > 0 && trail[trail.length - 1] !== here()) {
        trail.pop();
    }
}

export function openOver(url: string): void {
    settle();
    trail.push(url);
    router.visit(url, { preserveScroll: true, preserveState: true });
}

export function stepBack(fallback: string): void {
    settle();
    if (trail.length > 0) {
        trail.pop();
        window.history.back();
    } else {
        router.visit(fallback, { replace: true, preserveScroll: true, preserveState: true });
    }
}

export function closeOver(fallback: string): void {
    settle();
    if (trail.length > 0) {
        const steps = trail.length;
        trail = [];
        window.history.go(-steps);
    } else {
        router.visit(fallback, { replace: true, preserveScroll: true, preserveState: true });
    }
}

const NOTE = 'ground.note';

export function leaveNote(text: string): void {
    sessionStorage.setItem(NOTE, text);
}

export function takeNote(): string | null {
    const note = sessionStorage.getItem(NOTE);
    sessionStorage.removeItem(NOTE);
    return note;
}
