import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useCardMotion } from './useCardMotion';

interface Pickup<T> {
    item: T;
    pointer: number | 'touch';
    target: EventTarget;
    holdTimer?: number;
    x: number;
    y: number;
    box: DOMRect;
    offsetX: number;
    offsetY: number;
}

function inside(bounds: DOMRect, x: number, y: number) {
    return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

function columnAt(board: HTMLElement, ids: number[], x: number) {
    const slots = board.firstElementChild!.children;
    if (slots.length < 2) return ids[0];
    const first = slots[0].getBoundingClientRect();
    const pitch = slots[1].getBoundingClientRect().left - first.left;
    const index = Math.round((x - first.left - first.width / 2) / pitch);
    return ids[Math.max(0, Math.min(index, ids.length - 1))];
}

export function useBoardDrag<T extends { kind: 'card' | 'column'; state: number }>(
    ids: number[],
    drop: (item: T, destination: number) => void,
    restoreFocus: (item: T) => void,
) {
    const { area, captureCards } = useCardMotion();
    const layer = useRef<HTMLDivElement>(null);
    const pickup = useRef<Pickup<T> | null>(null);
    const [drag, setDrag] = useState<{ item: T; destination: number; box: DOMRect; scroll: number } | null>(null);

    function release() {
        clearTimeout(pickup.current?.holdTimer);
        pickup.current = null;
    }

    function cancel() {
        if (drag?.item.kind === 'card') captureCards(layer.current);
        release();
        setDrag(null);
    }

    useLayoutEffect(() => {
        const held = pickup.current;
        if (held?.pointer === 'touch' && held.target instanceof Node && !held.target.isConnected) cancel();
    });

    function start(event: PointerEvent | React.TouchEvent, item: T) {
        const touch = 'touches' in event;
        if (pickup.current) return;
        if (touch ? event.touches.length !== 1 || ids.length < 2 : !event.isPrimary || event.button !== 0) return;
        const box = event.currentTarget.closest(item.kind === 'card' ? 'article' : 'section')!.getBoundingClientRect();
        const { clientX: x, clientY: y } = touch ? event.touches[0] : event;
        const held: Pickup<T> = {
            item,
            box,
            x,
            y,
            offsetX: x - box.left,
            offsetY: y - box.top,
            target: event.target,
            pointer: touch ? 'touch' : event.pointerId,
        };
        pickup.current = held;
        if (!touch) {
            event.currentTarget.setPointerCapture(event.pointerId);
            return;
        }
        held.holdTimer = window.setTimeout(() => {
            held.holdTimer = undefined;
            lift(held);
            setDrag({ item, destination: item.state, box, scroll: 0 });
        }, 300);
    }

    function lift({ box }: Pickup<T>) {
        const ghost = layer.current!;
        ghost.style.width = box.width + 'px';
        ghost.style.height = box.height + 'px';
        ghost.style.translate = `${box.left}px ${box.top}px`;
    }

    function preview(board: HTMLDivElement, held: Pickup<T>) {
        const { item, box, x, y } = held;
        const bounds = board.getBoundingClientRect();
        const over = inside(bounds, x, y) ? columnAt(board, ids, x) : null;
        const destination = over ?? item.state;
        const scroll = over === null ? 0 : x < bounds.left + 44 ? -1 : x > bounds.right - 44 ? 1 : 0;
        if (item.kind === 'card' && drag?.destination !== destination) captureCards(null);
        if (drag?.destination !== destination || drag.scroll !== scroll) setDrag({ item, destination, box, scroll });
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        const held = pickup.current;
        if (!held || event.pointerId !== held.pointer) return;
        const { clientX: x, clientY: y } = event;
        if (!drag && Math.hypot(x - held.x, y - held.y) < 6) return;
        if (!drag) {
            event.currentTarget.setPointerCapture(event.pointerId);
            lift(held);
        }
        follow(held, x, y);
    }

    const touchMove = useEffectEvent((event: TouchEvent) => {
        const held = pickup.current;
        if (held?.pointer !== 'touch') return;
        const { clientX: x, clientY: y } = event.touches[0];
        if (held.holdTimer !== undefined) {
            if (Math.hypot(x - held.x, y - held.y) > 8) cancel();
            return;
        }
        if (!event.cancelable) return cancel();
        event.preventDefault();
        follow(held, x, y);
    });

    function follow(held: Pickup<T>, x: number, y: number) {
        held.x = x;
        held.y = y;
        const top = held.item.kind === 'column' ? held.box.top : y - held.offsetY;
        layer.current!.style.translate = `${x - held.offsetX}px ${top}px`;
        preview(area.current!, held);
    }

    function scrolled(event: React.UIEvent<HTMLDivElement>) {
        if (drag && pickup.current) preview(event.currentTarget, pickup.current);
    }

    function end(event: PointerEvent | React.TouchEvent) {
        const touch = 'changedTouches' in event;
        if (pickup.current?.pointer !== (touch ? 'touch' : event.pointerId)) return;
        cancel();
        if (!drag) return;
        if (touch) event.preventDefault();
        const { clientX: x, clientY: y } = touch ? event.changedTouches[0] : event;
        const board = area.current!;
        const destination = touch ? columnAt(board, ids, x) : drag.destination;
        if (inside(board.getBoundingClientRect(), x, y) && destination !== drag.item.state) {
            drop(drag.item, destination);
        } else {
            restoreFocus(drag.item);
        }
    }

    const scroll = drag?.scroll;
    useEffect(() => {
        const board = area.current;
        if (!board || !scroll) return;
        let previous = performance.now();
        const advance = (now: number) => {
            if (!pickup.current) return;
            const before = board.scrollLeft;
            board.scrollLeft += scroll * Math.min(24, Math.max(1, (now - previous) * 0.55));
            previous = now;
            if (before !== board.scrollLeft) frame = requestAnimationFrame(advance);
        };
        let frame = requestAnimationFrame(advance);
        return () => cancelAnimationFrame(frame);
    }, [area, scroll]);

    const interrupt = useEffectEvent(cancel);
    const escape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !pickup.current) return;
        cancel();
        if (drag) restoreFocus(drag.item);
    });
    useEffect(() => {
        const board = area.current!;
        const checkTouches = (event: TouchEvent) => {
            if (event.touches.length > 1) interrupt();
        };
        board.addEventListener('touchmove', touchMove, { passive: false });
        document.addEventListener('touchstart', checkTouches);
        document.addEventListener('keydown', escape);
        window.addEventListener('blur', interrupt);
        return () => {
            release();
            board.removeEventListener('touchmove', touchMove);
            document.removeEventListener('touchstart', checkTouches);
            document.removeEventListener('keydown', escape);
            window.removeEventListener('blur', interrupt);
        };
    }, [area]);

    return {
        drag,
        layer,
        start,
        bindings: {
            ref: area,
            onScroll: scrolled,
            onPointerMove: move,
            onPointerUp: end,
            onPointerCancel: cancel,
            onTouchEnd: end,
            onTouchCancel: cancel,
        },
    };
}
