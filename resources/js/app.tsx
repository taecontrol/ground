import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';
import { LocaleProvider } from '@/i18n/locale';
import type { SharedProps } from '@/types';

void createInertiaApp<SharedProps>({
    serverHead: true,
    progress: {
        color: '#214fda',
    },
    withApp: (app, { page }) => <LocaleProvider initial={page.props.locale}>{app}</LocaleProvider>,
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
