import { useLayoutEffect, useRef } from 'react';
import { prefersMotion } from '@/lib/motion';

const selector = 'article[data-card]:not([hidden])';
const timing = { id: 'board-move', duration: 200, easing: 'cubic-bezier(.25,.45,.25,1)' };

interface Snapshot {
    positions: Map<string, DOMRect>;
    left: number;
    landing?: { card: string; box: DOMRect; copy: HTMLElement } | null;
}

function land(board: HTMLElement, card: HTMLElement, { box, copy }: NonNullable<Snapshot['landing']>) {
    const bounds = board.getBoundingClientRect();
    const slot = card.getBoundingClientRect();
    copy.removeAttribute('data-card');
    copy.inert = true;
    copy.style.position = 'absolute';
    copy.style.left = `${slot.left - bounds.left + board.scrollLeft}px`;
    copy.style.top = `${slot.top - bounds.top}px`;
    copy.style.width = `${slot.width}px`;
    board.append(copy);
    const flight = copy.animate(
        [{ translate: `${box.left - slot.left}px ${box.top - slot.top}px` }, { translate: '0 0', boxShadow: 'none' }],
        timing,
    );
    flight.onfinish = flight.oncancel = () => copy.remove();
    card.animate([{ opacity: 0 }, { opacity: 0 }], timing);
}

export function useCardMotion() {
    const area = useRef<HTMLDivElement>(null);
    const before = useRef<Snapshot | null>(null);

    useLayoutEffect(() => {
        const board = area.current;
        const snapshot = before.current;
        if (!board || !snapshot) return;
        before.current = null;
        const { landing, positions, left } = snapshot;
        const landed = landing && board.querySelector<HTMLElement>(`[data-card="${landing.card}"]:not([hidden])`);
        const list = landed?.closest<HTMLElement>('[data-cards]');
        if (landed && list) {
            const bounds = list.getBoundingClientRect();
            const box = landed.getBoundingClientRect();
            if (box.top < bounds.top) list.scrollTop += box.top - bounds.top - 8;
            else if (box.bottom > bounds.bottom) list.scrollTop += box.bottom - bounds.bottom + 8;
        }
        if (!prefersMotion()) return;
        for (const animation of board.getAnimations({ subtree: true })) {
            if (animation.id === timing.id) animation.cancel();
        }
        for (const card of board.querySelectorAll<HTMLElement>(selector)) {
            const from = positions.get(card.dataset.card!);
            if (card === landed || !from) continue;
            const to = card.getBoundingClientRect();
            const x = from.left - to.left + board.scrollLeft - left;
            const y = from.top - to.top;
            if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
            card.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], timing);
        }
        if (landed) land(board, landed, landing);
    });

    function captureCards(layer: HTMLElement | null) {
        const board = area.current;
        if (!board) return;
        const floating = layer?.querySelector<HTMLElement>(selector);
        const positions = new Map<string, DOMRect>();
        for (const card of board.querySelectorAll<HTMLElement>(selector)) {
            positions.set(card.dataset.card!, card.getBoundingClientRect());
        }
        before.current = {
            positions,
            left: board.scrollLeft,
            landing: floating && {
                card: floating.dataset.card!,
                box: floating.getBoundingClientRect(),
                copy: floating.cloneNode(true) as HTMLElement,
            },
        };
    }

    return { area, captureCards };
}
