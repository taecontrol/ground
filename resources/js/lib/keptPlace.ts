import { useLayoutEffect, type RefObject } from 'react';
import { prefersMotion } from './motion';

const places = new Map<string, ScrollToOptions>();
const KEEPS = 'data-keeps-place';

const SPACES = 'spaces/';

export function inSpace(id: string, view: 'notes' | 'board' | `board/${number}` | 'list'): string {
    return `${SPACES}${id}/${view}`;
}

export function forgetPlacesInSpaces() {
    for (const name of places.keys()) {
        if (name.startsWith(SPACES)) places.delete(name);
    }
}

export function useKeptPlace(pane: RefObject<HTMLElement | null>, name: string | null) {
    useLayoutEffect(() => {
        const kept = pane.current;
        if (!kept || name === null) return;
        const keep = () => {
            if (kept.clientHeight > 0) places.set(name, { left: kept.scrollLeft, top: kept.scrollTop });
        };
        const place = places.get(name);
        if (place) kept.scrollTo(place);
        kept.setAttribute(KEEPS, '');
        kept.addEventListener('scroll', keep);
        return () => {
            kept.removeAttribute(KEEPS);
            kept.removeEventListener('scroll', keep);
        };
    }, [pane, name]);
}

export function returnToTop(): boolean {
    const scrolled = Array.from(document.querySelectorAll<HTMLElement>(`[${KEEPS}]`)).filter(
        (pane) => pane.clientHeight > 0 && pane.scrollTop > 0,
    );
    scrolled.forEach((pane) => pane.scrollTo({ top: 0, behavior: prefersMotion() ? 'smooth' : 'instant' }));

    return scrolled.length > 0;
}
