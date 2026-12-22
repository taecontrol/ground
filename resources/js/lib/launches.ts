import { router } from '@inertiajs/react';

const START = '/';

interface LaunchQueue {
    setConsumer(receive: (launch: { targetURL?: string | null }) => void): void;
}

export function receiveLaunches() {
    (window as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(({ targetURL }) => {
        if (!targetURL) return;
        const { pathname, search, hash } = new URL(targetURL);
        if (pathname !== START && pathname !== window.location.pathname) router.visit(pathname + search + hash);
    });
}
