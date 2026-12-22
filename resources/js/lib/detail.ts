import { router, usePage } from '@inertiajs/react';
import { useEffect } from 'react';

const overItsList = new Set<string>();
let held: string | null = null;
let leaving = false;

const stay = { preserveState: true, preserveScroll: true };

function closeDialogs() {
    leaving = true;
    for (const dialog of document.querySelectorAll('dialog[open]')) {
        dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    }
    leaving = false;
}

export function watchDetails() {
    window.addEventListener('popstate', (event) => {
        leaving = false;
        const { pathname, search } = window.location;
        if (pathname !== held || !event.state) return;
        event.stopImmediatePropagation();
        router.cancelAll({ async: false, prefetch: false });
        closeDialogs();
        router.replace({ url: pathname + search, ...stay });
    });
}

function showDetail(name: string, value: string | number) {
    const { pathname, search } = window.location;
    const url = `${pathname}?${name}=${value}`;
    if (url === pathname + search) return;
    if (!search || overItsList.has(pathname + search)) overItsList.add(url);
    if (search) router.replace({ url, ...stay });
    else router.push({ url, ...stay });
}

function dropDetail() {
    if (!leaving) router.replace({ url: window.location.pathname, ...stay });
}

export function leaveDetail(): boolean {
    const { pathname, search } = window.location;
    if (pathname !== held || !search) return false;
    if (leaving) return true;
    if (overItsList.has(pathname + search)) {
        leaving = true;
        window.history.back();
    } else {
        dropDetail();
    }
    return true;
}

export function useDetail(name: string, on = true) {
    const [path, search] = usePage().url.split(/[?#]/);

    useEffect(() => {
        if (!on) return;
        held = path;
        return () => {
            held = null;
        };
    }, [on, path]);

    return {
        detail: on ? new URLSearchParams(search).get(name) : null,
        show: (value: string | number) => showDetail(name, value),
        hide: leaveDetail,
        drop: dropDetail,
    };
}
