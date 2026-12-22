import { router } from '@inertiajs/react';

const START = '/';
const PASSING = '[role=combobox], [type=search], [type=checkbox], [type=radio]';

const written = new WeakSet<Element>();

interface LaunchQueue {
    setConsumer(receive: (launch: { targetURL?: string | null }) => void): void;
}

function rememberWriting({ target }: Event) {
    const dialog = target instanceof Element && !target.matches(PASSING) && target.closest('dialog');
    if (dialog) written.add(dialog);
}

function open(path: string) {
    const dialog = [...document.querySelectorAll('dialog[open]')].find((shown) => written.has(shown));
    if (dialog) dialog.addEventListener('close', () => open(path), { once: true });
    else {
        router.visit(path, {
            fresh: true,
            onNetworkError: () => {
                window.location.assign(path);
                return false;
            },
        });
    }
}

export function receiveLaunches() {
    document.addEventListener('input', rememberWriting, true);
    navigator.serviceWorker?.addEventListener('message', ({ data }: MessageEvent<{ open?: string } | null>) => {
        if (data?.open) open(data.open);
    });
    (window as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(({ targetURL }) => {
        if (!targetURL) return;
        const { pathname, search, hash } = new URL(targetURL);
        if (pathname !== START && pathname !== window.location.pathname) open(pathname + search + hash);
    });
}
