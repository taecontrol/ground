import { useLayoutEffect, useRef } from 'react';
import { prefersMotion } from '@/lib/motion';

const selector = 'article[data-card]:not([hidden])';

interface Snapshot {
    positions: Map<string, DOMRect>;
    left: number;
    top: number;
    floating?: string;
    shadow?: string;
}

function revealRow(board: HTMLElement, row: HTMLElement) {
    const bounds = board.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.bottom < bounds.top) board.scrollTop += box.top - bounds.top;
    if (box.top > bounds.bottom) board.scrollTop += box.bottom - bounds.bottom;
}

export function useCardMotion() {
    const area = useRef<HTMLDivElement>(null);
    const before = useRef<Snapshot | null>(null);

    useLayoutEffect(() => {
        const board = area.current;
        const snapshot = before.current;
        if (!board || !snapshot) return;
        before.current = null;
        const track = board.firstElementChild as HTMLElement;
        const { floating, positions, left, top, shadow } = snapshot;
        if (floating) {
            track.style.minHeight = '';
            const row = board.querySelector<HTMLElement>(`[data-card="${floating}"]`);
            if (row) revealRow(board, row);
        }
        if (!positions.size) return;
        for (const animation of board.getAnimations({ subtree: true })) {
            if (animation.id === 'board-move') animation.cancel();
        }
        const shift = board.scrollTop - top;
        const timing = {
            id: 'board-move',
            duration: shift ? 360 : 200,
            easing: 'cubic-bezier(.25,.45,.25,1)',
        };
        for (const card of board.querySelectorAll<HTMLElement>(selector)) {
            const from = positions.get(card.dataset.card!);
            if (!from) continue;
            const to = card.getBoundingClientRect();
            const x = from.left - to.left + board.scrollLeft - left;
            const y = from.top - to.top;
            if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
            const landing = card.dataset.card === floating;
            card.animate(
                [
                    { translate: `${x}px ${y}px`, ...(landing && { boxShadow: shadow, zIndex: 1 }) },
                    { translate: '0 0', ...(landing && { boxShadow: 'none', zIndex: 1 }) },
                ],
                timing,
            );
        }
        if (shift) {
            for (const row of track.querySelectorAll('section > :not([data-card])')) {
                row.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], timing);
            }
        }
    });

    function captureCards(layer: HTMLElement | null) {
        const board = area.current;
        if (!board) return;
        const track = board.firstElementChild as HTMLElement;
        const floating = layer?.querySelector<HTMLElement>(selector);
        const positions = new Map<string, DOMRect>();
        if (prefersMotion()) {
            for (const card of board.querySelectorAll<HTMLElement>(selector)) {
                positions.set(card.dataset.card!, card.getBoundingClientRect());
            }
            if (floating) positions.set(floating.dataset.card!, floating.getBoundingClientRect());
        }
        const top = board.scrollTop;
        if (!layer && top > 0) track.style.minHeight = top + board.clientHeight + 'px';
        if (layer && !floating) track.style.minHeight = '';
        before.current = {
            positions,
            top,
            left: board.scrollLeft,
            floating: floating?.dataset.card,
            shadow: floating ? getComputedStyle(floating).boxShadow : undefined,
        };
    }

    return { area, captureCards };
}
