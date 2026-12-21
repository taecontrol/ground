import { router, usePage, type createInertiaApp } from '@inertiajs/react';
import { useEffect } from 'react';
import { chosenLocale } from '@/i18n/locale';
import type { SharedProps } from '@/types';

type OpenedPage = NonNullable<NonNullable<Parameters<typeof createInertiaApp<SharedProps>>[0]>['page']>;

const SCREEN = '/offline';

export function openKeptScreen(): OpenedPage | undefined {
    const embedded = document.querySelector('script[data-page]')?.textContent;
    const page = embedded ? (JSON.parse(embedded) as OpenedPage) : undefined;
    if (page?.component !== 'Offline') {
        return undefined;
    }
    router.clearHistory();
    const { pathname, search } = window.location;

    return {
        ...page,
        url: pathname + search,
        props: { ...page.props, locale: chosenLocale() ?? page.props.locale },
    };
}

export async function reachable(signal: AbortSignal): Promise<boolean> {
    try {
        const reply = await fetch('/up', { signal, cache: 'no-store', redirect: 'error' });
        return reply.ok;
    } catch {
        return false;
    }
}

export function openWhatWasAsked() {
    if (window.location.pathname === SCREEN) {
        window.location.replace('/');
    } else {
        window.location.reload();
    }
}

export function useOfflineScreen() {
    const { version } = usePage<SharedProps>();
    useEffect(() => {
        if (import.meta.env.PROD && 'serviceWorker' in navigator) {
            navigator.serviceWorker.register(`/sw.js?${version}`).catch(() => {});
        }
    }, [version]);
}
