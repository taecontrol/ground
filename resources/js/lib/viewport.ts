import { useEffect, useSyncExternalStore } from 'react';

const PHONE = '(max-width: 820px)';

function watchWidth(notify: () => void) {
    const phone = window.matchMedia(PHONE);
    phone.addEventListener('change', notify);
    return () => phone.removeEventListener('change', notify);
}

export function usePhoneWidth(): boolean {
    return useSyncExternalStore(
        watchWidth,
        () => window.matchMedia(PHONE).matches,
        () => false,
    );
}

export function useKeepFocusedFieldVisible() {
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) {
            return;
        }
        const reveal = () => {
            const focused = document.activeElement;
            if (focused instanceof HTMLInputElement) {
                focused.scrollIntoView({ block: 'center' });
            }
        };
        viewport.addEventListener('resize', reveal);
        return () => viewport.removeEventListener('resize', reveal);
    }, []);
}
