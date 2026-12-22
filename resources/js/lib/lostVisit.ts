import { router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

export function useLostVisit(): Element | null {
    const [lost, setLost] = useState<Element | null>(null);

    useEffect(() => {
        let asked = false;
        const forget = () => {
            asked = false;
            setLost(null);
        };
        const stops = [
            router.on('before', ({ detail: { visit } }) => {
                if (visit.method === 'get' && !visit.async && !visit.prefetch) {
                    asked = true;
                    setLost(null);
                }
            }),
            router.on('networkError', (event) => {
                if (asked) {
                    event.preventDefault();
                    setLost([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body);
                }
            }),
            router.on('navigate', forget),
        ];
        window.addEventListener('online', forget);
        return () => {
            stops.forEach((stop) => stop());
            window.removeEventListener('online', forget);
        };
    }, []);

    return lost;
}
