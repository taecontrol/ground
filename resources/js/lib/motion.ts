import { router } from '@inertiajs/react';

export function prefersMotion(): boolean {
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const ARRIVAL = 'ground.arrival';

export function announceArrival(): void {
    sessionStorage.setItem(ARRIVAL, '1');
}

export function takeArrival(): boolean {
    const arriving = sessionStorage.getItem(ARRIVAL) === '1';
    sessionStorage.removeItem(ARRIVAL);
    return arriving;
}

export function leave(element: HTMLElement | null): Promise<void> {
    if (!element || !prefersMotion()) {
        return Promise.resolve();
    }
    element.classList.add('leaving');
    return new Promise((resolve) => window.setTimeout(resolve, 150));
}

export function reopen(): void {
    router.visit('/', { replace: true, onNetworkError: () => window.location.assign('/') });
}

export async function enterHome(element: HTMLElement | null): Promise<void> {
    await leave(element);
    announceArrival();
    reopen();
}
