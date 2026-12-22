import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';
import { LocaleProvider } from '@/i18n/locale';
import { watchDetails } from '@/lib/detail';
import { watchInstallPrompt } from '@/lib/install';
import { receiveLaunches } from '@/lib/launches';
import { endNotificationsOnceSignedOut } from '@/lib/notifications';
import { openKeptScreen } from '@/lib/offline';
import { openScreensAtOnce } from '@/lib/openAtOnce';
import { discardSetupDraft } from '@/lib/setupDraft';
import { watchPhoneGestures } from '@/lib/travel';
import type { SharedProps } from '@/types';

if (typeof document !== 'undefined') {
    watchDetails();
    openScreensAtOnce();
}

void createInertiaApp<SharedProps>({
    page: typeof document === 'undefined' ? undefined : openKeptScreen(),
    serverHead: true,
    progress: {
        color: 'var(--color-blue)',
    },
    defaults: {
        prefetch: { cacheFor: '5s' },
    },
    withApp: (app, { page }) => <LocaleProvider initial={page.props.locale}>{app}</LocaleProvider>,
}).then(() => {
    if (typeof document !== 'undefined') {
        document.querySelector('script[data-page]')?.remove();
        receiveLaunches();
    }
});

if (typeof document !== 'undefined') {
    watchInstallPrompt();
    endNotificationsOnceSignedOut();
    watchPhoneGestures();
    document.addEventListener(
        'pointerdown',
        (event) => {
            document.documentElement.dataset.input = event.pointerType;
        },
        true,
    );
    document.addEventListener(
        'keydown',
        (event) => {
            if (
                !event.isComposing &&
                event.key !== 'Unidentified' &&
                document.documentElement.dataset.input !== 'keyboard'
            )
                document.documentElement.dataset.input = 'keyboard';
        },
        true,
    );
    const address = (url: string) => url.split('#')[0];
    let shown = window.location.pathname + window.location.search;

    router.on('navigate', (event) => {
        if (event.detail.page.component !== 'Setup') discardSetupDraft();
        const next = address(event.detail.page.url);
        if (next !== shown) {
            shown = next;
            window.requestAnimationFrame(() => {
                const main = document.querySelector('main');
                if (!main?.contains(document.activeElement)) {
                    main?.focus({ preventScroll: true });
                }
            });
        }
    });
    router.on('clientVisit', (event) => {
        shown = address(event.detail.page.url);
    });
}

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
