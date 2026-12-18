import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react';

interface Pickup<T> {
    item: T;
    pointer: number;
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
    const layer = useRef<HTMLDivElement>(null);
    const pickup = useRef<Pickup<T> | null>(null);
    const [drag, setDrag] = useState<{ item: T; destination: number; box: DOMRect; scroll: number } | null>(null);

    function cancel() {
        pickup.current = null;
        setDrag(null);
    }

    function start(event: PointerEvent, item: T) {
        if (!event.isPrimary || event.button !== 0) return;
        const element = event.currentTarget.closest(item.kind === 'card' ? 'article' : 'section')!;
        const box = element.getBoundingClientRect();
        const { clientX: x, clientY: y } = event;
        pickup.current = { item, box, pointer: event.pointerId, x, y, offsetX: x - box.left, offsetY: y - box.top };
        event.currentTarget.setPointerCapture(event.pointerId);
    }

    function preview(board: HTMLDivElement, held: Pickup<T>) {
        const { item, box, x, y } = held;
        const bounds = board.getBoundingClientRect();
        const over = inside(bounds, x, y) ? columnAt(board, ids, x) : null;
        const destination = over ?? item.state;
        const scroll = over === null ? 0 : x < bounds.left + 44 ? -1 : x > bounds.right - 44 ? 1 : 0;
        if (drag?.destination !== destination || drag.scroll !== scroll) setDrag({ item, destination, box, scroll });
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        const held = pickup.current;
        if (!held || event.pointerId !== held.pointer) return;
        const { clientX: x, clientY: y } = event;
        if (!drag && Math.hypot(x - held.x, y - held.y) < 6) return;
        const board = event.currentTarget;
        const ghost = layer.current!;
        if (!drag) {
            board.setPointerCapture(event.pointerId);
            ghost.style.width = held.box.width + 'px';
            ghost.style.height = held.box.height + 'px';
        }
        held.x = x;
        held.y = y;
        const top = held.item.kind === 'column' ? held.box.top : y - held.offsetY;
        ghost.style.translate = `${x - held.offsetX}px ${top}px`;
        preview(board, held);
    }

    function scrolled(event: React.UIEvent<HTMLDivElement>) {
        if (drag && pickup.current) preview(event.currentTarget, pickup.current);
    }

    function end(event: PointerEvent<HTMLDivElement>) {
        if (event.pointerId !== pickup.current?.pointer) return;
        cancel();
        if (!drag) return;
        if (
            inside(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY) &&
            drag.destination !== drag.item.state
        ) {
            drop(drag.item, drag.destination);
        } else {
            restoreFocus(drag.item);
        }
    }

    const area = useRef<HTMLDivElement>(null);
    const scroll = drag?.scroll;
    useEffect(() => {
        const board = area.current;
        if (!board || !scroll) return;
        let previous = performance.now();
        const advance = (now: number) => {
            const before = board.scrollLeft;
            board.scrollLeft += scroll * Math.min(24, Math.max(1, (now - previous) * 0.55));
            previous = now;
            if (before !== board.scrollLeft) frame = requestAnimationFrame(advance);
        };
        let frame = requestAnimationFrame(advance);
        return () => cancelAnimationFrame(frame);
    }, [scroll]);

    const escape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !drag) return;
        cancel();
        restoreFocus(drag.item);
    });
    const active = drag !== null;
    useEffect(() => {
        if (!active) return;
        document.addEventListener('keydown', escape);
        window.addEventListener('blur', cancel);
        return () => {
            document.removeEventListener('keydown', escape);
            window.removeEventListener('blur', cancel);
        };
    }, [active]);

    return {
        drag,
        layer,
        start,
        bindings: { ref: area, onScroll: scrolled, onPointerMove: move, onPointerUp: end, onPointerCancel: cancel },
    };
}
