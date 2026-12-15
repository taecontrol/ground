import { router } from '@inertiajs/react';
import { useEffect } from 'react';

const SHOWN_TO = 'ground.shown-to';

export const NOBODY = 'nobody';

export function useHistoryOf(viewer: string) {
    useEffect(() => {
        const earlier = window.sessionStorage.getItem(SHOWN_TO) ?? NOBODY;
        if (earlier !== viewer) {
            if (earlier !== NOBODY) {
                router.clearHistory();
            }
            window.sessionStorage.setItem(SHOWN_TO, viewer);
        }
    }, [viewer]);
}
