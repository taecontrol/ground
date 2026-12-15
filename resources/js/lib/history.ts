import { router } from '@inertiajs/react';
import { useEffect } from 'react';

const SHOWN_TO = 'ground.shown-to';

export function useHistoryOf(viewer: string) {
    useEffect(() => {
        if (window.sessionStorage.getItem(SHOWN_TO) !== viewer) {
            router.clearHistory();
            window.sessionStorage.setItem(SHOWN_TO, viewer);
        }
    }, [viewer]);
}
