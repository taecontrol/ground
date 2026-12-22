import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';
import { LocaleProvider } from '@/i18n/locale';
import { watchReturns } from '@/lib/closeRequest';
import { watchInstallPrompt } from '@/lib/install';
import { openKeptScreen } from '@/lib/offline';
import { discardSetupDraft } from '@/lib/setupDraft';
import { watchPhoneGestures } from '@/lib/travel';
import type { SharedProps } from '@/types';

if (typeof document !== 'undefined') watchReturns();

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
    }
});

if (typeof document !== 'undefined') {
    watchInstallPrompt();
    watchPhoneGestures();
    let path = window.location.pathname;

    router.on('navigate', (event) => {
        if (event.detail.page.component !== 'Setup') discardSetupDraft();
        const next = event.detail.page.url.split(/[?#]/)[0];
        if (next !== path) {
            path = next;
            window.requestAnimationFrame(() => {
                const main = document.querySelector('main');
                if (!main?.contains(document.activeElement)) {
                    main?.focus({ preventScroll: true });
                }
            });
        }
    });
}

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
