import { useEffect, useEffectEvent } from 'react';

interface Watcher {
    onclose: (() => void) | null;
    destroy(): void;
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
