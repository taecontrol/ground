import { router } from '@inertiajs/react';

const START = '/';
const WRITING =
    'dialog[open] :is(textarea:not([readonly]), input:not([type=search], [type=checkbox], [type=radio], [readonly]))';

interface LaunchQueue {
    setConsumer(receive: (launch: { targetURL?: string | null }) => void): void;
}

function open(path: string) {
    const field = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(WRITING)].find(
        ({ value }) => value,
    );
    const dialog = field?.closest('dialog');
    if (dialog) dialog.addEventListener('close', () => open(path), { once: true });
    else router.visit(path);
}

export function receiveLaunches() {
    (window as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(({ targetURL }) => {
        if (!targetURL) return;
        const { pathname, search, hash } = new URL(targetURL);
        if (pathname !== START && pathname !== window.location.pathname) open(pathname + search + hash);
    });
}
