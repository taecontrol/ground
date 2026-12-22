import { router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

export function useLostVisit(): boolean {
    const [lost, setLost] = useState(false);

    useEffect(() => {
        let asked = false;
        const forget = () => {
            asked = false;
            setLost(false);
        };
        const stops = [
            router.on('before', ({ detail: { visit } }) => {
                if (visit.method === 'get' && !visit.async && !visit.prefetch) {
                    asked = true;
                    setLost(false);
                }
            }),
            router.on('networkError', (event) => {
                if (asked) {
                    event.preventDefault();
                    setLost(true);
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
