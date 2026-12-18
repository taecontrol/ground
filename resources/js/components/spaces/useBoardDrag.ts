import { useEffect, useRef, useState, type PointerEvent } from 'react';

interface Drag<T> {
    item: T;
    x: number;
    y: number;
    over: number | null;
}

function columnAt(x: number, y: number) {
    const column = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]');
    return column ? Number(column.dataset.column) : null;
}

export function useBoardDrag<T>(drop: (item: T, destination: number) => void) {
    const area = useRef<HTMLDivElement>(null);
    const pickup = useRef<{ item: T; pointer: number; x: number; y: number } | null>(null);
    const [drag, setDrag] = useState<Drag<T> | null>(null);

    function cancel() {
        pickup.current = null;
        setDrag(null);
    }

    function start(event: PointerEvent, item: T) {
        if (!event.isPrimary || event.button !== 0) return;
        pickup.current = { item, pointer: event.pointerId, x: event.clientX, y: event.clientY };
        (event.target as Element).setPointerCapture(event.pointerId);
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        const held = pickup.current;
        if (!held || event.pointerId !== held.pointer) return;
        const { clientX: x, clientY: y } = event;
        if (!drag && Math.hypot(x - held.x, y - held.y) < 6) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ item: held.item, x, y, over: columnAt(x, y) });
    }

    function end(event: PointerEvent) {
        if (event.pointerId !== pickup.current?.pointer) return;
        cancel();
        const target = columnAt(event.clientX, event.clientY);
        if (drag && target !== null) drop(drag.item, target);
    }

    const x = drag?.x;
    const y = drag?.y;
    useEffect(() => {
        const board = area.current;
        if (!board || x === undefined || y === undefined) return;
        const escape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') cancel();
        };
        document.addEventListener('keydown', escape);
        const bounds = board.getBoundingClientRect();
        const step = x < bounds.left + 36 ? -10 : x > bounds.right - 36 ? 10 : 0;
        let frame = 0;
        if (step && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
            const scroll = () => {
                const before = board.scrollLeft;
                board.scrollLeft += step;
                if (board.scrollLeft === before) return;
                const over = columnAt(x, y);
                setDrag((current) => (current && current.over !== over ? { ...current, over } : current));
                frame = requestAnimationFrame(scroll);
            };
            frame = requestAnimationFrame(scroll);
        }
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('keydown', escape);
        };
    }, [x, y]);

    return { drag, start, bindings: { ref: area, onPointerMove: move, onPointerUp: end, onPointerCancel: cancel } };
}
