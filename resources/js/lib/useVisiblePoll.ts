import { useEffect, useEffectEvent } from 'react';

export function useVisiblePoll<T>(
    request: unknown,
    attempt: number,
    read: (signal: AbortSignal) => Promise<T>,
    receive: (value: T) => boolean,
    defer = false,
) {
    const fetch = useEffectEvent(read);
    const apply = useEffectEvent(receive);
    useEffect(() => {
        let controller: AbortController;
        let timer: number;
        let delayed = defer && !document.hidden;
        function stop() {
            controller?.abort();
            window.clearTimeout(timer);
        }
        function start() {
            stop();
            if (document.hidden) return;
            controller = new AbortController();
            const { signal } = controller;
            async function load() {
                const reply = await fetch(AbortSignal.any([signal, AbortSignal.timeout(15000)]));
                if (!signal.aborted && apply(reply)) timer = window.setTimeout(load, 5000);
            }
            if (delayed) {
                delayed = false;
                timer = window.setTimeout(load, 5000);
            } else {
                void load();
            }
        }
        start();
        document.addEventListener('visibilitychange', start);
        return () => {
            document.removeEventListener('visibilitychange', start);
            stop();
        };
    }, [request, attempt, defer]);
}
