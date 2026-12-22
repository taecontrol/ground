import { router } from '@inertiajs/react';
import { useEffect, useEffectEvent, useRef } from 'react';

interface Watcher {
    onclose: (() => void) | null;
    destroy(): void;
}

const awaited: (() => void)[] = [];

export function watchReturns() {
    window.addEventListener('popstate', (event) => {
        const act = awaited.pop();
        if (!act) return;
        event.stopImmediatePropagation();
        act();
    });
}

function onNextReturn(act: () => void): () => void {
    awaited.push(act);
    return () => {
        const at = awaited.lastIndexOf(act);
        if (at >= 0) awaited.splice(at, 1);
    };
}

export function useCloseRequest(open: boolean, close: () => void) {
    const asked = useEffectEvent(close);

    useEffect(() => {
        if (!open) return;
        const { CloseWatcher } = window as { CloseWatcher?: new () => Watcher };
        if (!CloseWatcher) return;
        const watching = new CloseWatcher();
        watching.onclose = () => asked();
        return () => watching.destroy();
    }, [open]);
}

export function useBackCloses(open: boolean, close: () => void) {
    const asked = useEffectEvent(close);
    const leaving = useRef(false);

    useEffect(() => {
        leaving.current = false;
        return () => {
            leaving.current = true;
        };
    }, []);

    useEffect(() => {
        if (!open) return;
        let returned = false;
        window.history.pushState(window.history.state, '');
        const stopReturn = onNextReturn(() => {
            returned = true;
            asked();
        });
        const stopVisits = router.on('before', ({ detail: { visit } }) => {
            if (!visit.async && !visit.prefetch) visit.replace = true;
        });
        return () => {
            stopReturn();
            stopVisits();
            if (!returned && !leaving.current) {
                onNextReturn(() => {});
                window.history.back();
            }
        };
    }, [open]);
}
