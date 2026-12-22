import { useLayoutEffect, type RefObject } from 'react';
import { prefersMotion } from './motion';
import { usePhoneWidth } from './viewport';

const STEP = 28;
const TRAVEL_MS = 220;

let earlier: number | null = null;
let movedByPhone = false;

export function watchPhoneGestures() {
    window.addEventListener('popstate', (event) => {
        movedByPhone = event.hasUAVisualTransition;
    });
}

export function useTravel(pane: RefObject<HTMLElement | null>, depth: number) {
    const phone = usePhoneWidth();

    useLayoutEffect(() => {
        const from = earlier;
        const shown = movedByPhone;
        earlier = depth;
        movedByPhone = false;
        if (from === null || from === depth || shown || !phone || !prefersMotion()) return;
        const start = from < depth ? STEP : -STEP;
        for (const part of pane.current?.children ?? []) {
            part.animate(
                [
                    { opacity: 0, translate: `${start}px 0` },
                    { opacity: 1, translate: '0 0' },
                ],
                { duration: TRAVEL_MS, easing: 'cubic-bezier(0.22, 0.8, 0.22, 1)' },
            );
        }
    }, [depth, pane, phone]);
}
