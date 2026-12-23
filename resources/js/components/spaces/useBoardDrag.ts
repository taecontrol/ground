import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { prefersMotion } from '@/lib/motion';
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
    restingScroll?: number;
}

type Direction = -1 | 0 | 1;

const HOLD_MS = 300;
const PAGE_MS = 1100;
const EDGE = 44;
const INTENT = 24;

function inReach(bounds: DOMRect, x: number, y: number) {
    return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

function columnsAtRest(board: HTMLElement, { restingScroll = board.scrollLeft }: Pickup<unknown>) {
    const ahead = board.scrollLeft - restingScroll;
    return Array.from(board.firstElementChild!.children, (slot) => {
        const { left, right } = slot.getBoundingClientRect();
        return { left: left + ahead, right: right + ahead };
    });
}

function frontColumn(board: HTMLElement, held: Pickup<unknown>) {
    const edge = board.getBoundingClientRect().left;
    return columnsAtRest(board, held).findIndex(({ left }) => left >= edge - 1);
}

function columnAt(board: HTMLElement, held: Pickup<unknown>, x: number, home: number) {
    const bounds = board.getBoundingClientRect();
    let nearest = home;
    let distance = Infinity;
    columnsAtRest(board, held).forEach(({ left, right }, index) => {
        const shown = Math.min(right, bounds.right) - Math.max(left, bounds.left);
        if (held.pointer === 'touch' && index !== home && shown < (right - left) / 2) return;
        const away = Math.abs(x - (left + right) / 2);
        if (away < distance) [nearest, distance] = [index, away];
    });
    return nearest;
}

function pull(bounds: DOMRect, { pointer, box, offsetX, x }: Pickup<unknown>, overFront: boolean): Direction {
    const left = x - offsetX;
    const travel = left - box.left;
    if (Math.abs(travel) < INTENT) return 0;
    const forward = travel > 0;
    const room = forward ? bounds.right - x : x - bounds.left;
    const overhang = forward ? left + box.width - bounds.right : bounds.left - left;
    if (room > EDGE && (pointer !== 'touch' || !overFront || overhang < box.width / 10)) return 0;
    return forward ? 1 : -1;
}

function stack(board: HTMLElement, destination: number) {
    return board.querySelector<HTMLElement>(`[data-column="${destination}"] [data-cards]`);
}

function insertionIndex(list: HTMLElement, number: number, top: number) {
    const style = getComputedStyle(list);
    let cursor = list.getBoundingClientRect().top + parseFloat(style.paddingTop) - list.scrollTop;
    const gap = parseFloat(style.rowGap);
    let index = 0;
    for (const card of list.querySelectorAll<HTMLElement>('article[data-card]:not([hidden])')) {
        if (Number(card.dataset.card) === number) continue;
        const height = card.offsetHeight;
        if (top < cursor + height / 2) break;
        index++;
        cursor += height + gap;
    }
    return index;
}

export function useBoardDrag<
    T extends { kind: 'card'; state: number; number: number } | { kind: 'column'; state: number },
>(ids: number[], drop: (item: T, destination: number, index?: number) => void, restoreFocus: (item: T) => void) {
    const { area, captureCards } = useCardMotion();
    const layer = useRef<HTMLDivElement>(null);
    const pickup = useRef<Pickup<T> | null>(null);
    const [selected, setSelected] = useState<T | null>(null);
    const [drag, setDrag] = useState<{
        item: T;
        pointer: Pickup<T>['pointer'];
        destination: number;
        box: DOMRect;
        scroll: Direction;
        index?: number;
    } | null>(null);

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
        if (held?.target instanceof Node && !held.target.isConnected && (held.pointer === 'touch' || !drag)) cancel();
        if (
            selected?.kind === 'card' &&
            !area.current?.querySelector(`[data-card="${selected.number}"] [aria-pressed="true"]`)
        )
            setSelected(null);
    });

    function start(event: PointerEvent | React.TouchEvent, item: T) {
        const touch = 'touches' in event;
        if (pickup.current) return;
        if (touch ? event.touches.length !== 1 : !event.isPrimary || event.button !== 0) return;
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
            if (item.kind === 'column') return;
        }
        held.holdTimer = window.setTimeout(() => {
            held.holdTimer = undefined;
            if (held.pointer === 'touch') held.restingScroll = area.current!.scrollLeft;
            else area.current!.setPointerCapture(held.pointer);
            lift(held);
            setDrag({ item, pointer: held.pointer, destination: item.state, box, scroll: 0 });
        }, HOLD_MS);
    }

    function handle(item: T) {
        return {
            onTouchStart: (event: React.TouchEvent) => start(event, item),
            onPointerDown: (event: PointerEvent) => {
                if (event.pointerType !== 'touch') start(event, item);
            },
        };
    }

    function lift({ box, holdTimer }: Pickup<T>) {
        clearTimeout(holdTimer);
        setSelected(null);
        const ghost = layer.current!;
        ghost.style.width = box.width + 'px';
        ghost.style.height = box.height + 'px';
        ghost.style.translate = `${box.left}px ${box.top}px`;
    }

    function preview(board: HTMLDivElement, held: Pickup<T>) {
        const { item, pointer, box, x, y } = held;
        const bounds = board.getBoundingClientRect();
        const over = inReach(bounds, x, y);
        const home = ids.indexOf(item.state);
        const target = over ? columnAt(board, held, x, home) : home;
        const destination = ids[target];
        const scroll = over && ids.length > 1 ? pull(bounds, held, target === frontColumn(board, held)) : 0;
        const list = over && item.kind === 'card' && stack(board, destination);
        const index = list && item.kind === 'card' ? insertionIndex(list, item.number, y - held.offsetY) : undefined;
        const changed = drag?.destination !== destination || drag.index !== index;
        if (item.kind === 'card' && changed) captureCards(null);
        if (changed || drag?.scroll !== scroll) setDrag({ item, pointer, destination, box, scroll, index });
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        const held = pickup.current;
        if (!held || event.pointerId !== held.pointer) return;
        const { clientX: x, clientY: y } = event;
        const starting = !drag || (held.item.kind === 'card' && drag.index === undefined);
        if (starting && Math.hypot(x - held.x, y - held.y) < 6) return;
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
        if (held.item.kind === 'card' && drag?.index === undefined && Math.hypot(x - held.x, y - held.y) < 6) return;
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
        const held = pickup.current;
        if (held?.pointer !== (touch ? 'touch' : event.pointerId)) return;
        cancel();
        if (!drag) return;
        if (touch) event.preventDefault();
        const { clientX: x, clientY: y } = touch ? event.changedTouches[0] : event;
        const board = area.current!;
        const moved = drag.item.kind === 'card' ? drag.index !== undefined : drag.destination !== drag.item.state;
        const over = inReach(board.getBoundingClientRect(), x, y);
        if (
            over &&
            !moved &&
            drag.item.kind === 'card' &&
            Math.hypot(x - held.box.left - held.offsetX, y - held.box.top - held.offsetY) < 8
        ) {
            setSelected(drag.item);
        } else if (moved && over) {
            drop(drag.item, drag.destination, drag.index);
        } else {
            restoreFocus(drag.item);
        }
    }

    function tap(event: React.MouseEvent<HTMLDivElement>) {
        if (selected?.kind !== 'card' || !(event.target instanceof Element)) return;
        const column = event.target.closest<HTMLElement>('[data-column]');
        if (!column) return;
        setSelected(null);
        if (!event.detail || event.target.closest('form, [data-add]')) return;
        event.stopPropagation();
        event.preventDefault();
        const destination = Number(column.dataset.column);
        const cards = column.querySelectorAll<HTMLElement>('article[data-card]:not([hidden])');
        let index = 0;
        for (const card of cards) {
            if (Number(card.dataset.card) === selected.number) continue;
            const { top, height } = card.getBoundingClientRect();
            if (event.clientY < top + height / 2) break;
            index++;
        }
        captureCards(null);
        drop(selected, destination, index);
    }

    const page = useEffectEvent((direction: Direction, immediate = false) => {
        const board = area.current;
        const held = pickup.current;
        if (!board || held?.restingScroll === undefined) return;
        const edge = board.getBoundingClientRect().left;
        const columns = columnsAtRest(board, held);
        const front = frontColumn(board, held);
        if (immediate && direction > 0 && drag?.destination !== ids[front]) return;
        const next = columns[front + direction];
        if (!next) return;
        const start = held.restingScroll + next.left - edge - parseFloat(getComputedStyle(board).scrollPaddingLeft);
        held.restingScroll = Math.max(0, Math.min(start, board.scrollWidth - board.clientWidth));
        board.scrollTo({ left: held.restingScroll, behavior: prefersMotion() ? 'smooth' : 'instant' });
        preview(board, held);
    });

    const scrollStack = useEffectEvent((elapsed: number) => {
        const held = pickup.current;
        const board = area.current;
        if (!board || !held || !drag || drag.index === undefined) return;
        const list = stack(board, drag.destination);
        if (!list || list.scrollHeight <= list.clientHeight) return;
        const { top, bottom } = list.getBoundingClientRect();
        const edge = Math.min(62, (bottom - top) / 3);
        const speed = Math.max(0, held.y - bottom + edge) - Math.max(0, top + edge - held.y);
        if (!speed) return;
        const previous = list.scrollTop;
        list.scrollTop += (Math.sign(speed) * Math.min(12, Math.max(1, Math.abs(speed) / 5)) * elapsed) / 16;
        if (previous !== list.scrollTop) preview(board, held);
    });
    const placing = drag?.index !== undefined;
    useEffect(() => {
        if (!placing) return;
        let previous = performance.now();
        let frame = requestAnimationFrame(function advance(now) {
            scrollStack(Math.min(32, now - previous));
            previous = now;
            frame = requestAnimationFrame(advance);
        });
        return () => cancelAnimationFrame(frame);
    }, [placing]);

    const scroll = drag?.scroll;
    useEffect(() => {
        const board = area.current;
        if (!board || !scroll) return;
        if (pickup.current?.pointer === 'touch') {
            page(scroll, true);
            const pages = setInterval(() => page(scroll), PAGE_MS);
            return () => clearInterval(pages);
        }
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

    const interrupt = useEffectEvent(() => {
        setSelected(null);
        cancel();
    });
    const outside = useEffectEvent((event: globalThis.PointerEvent) => {
        if (selected && event.target instanceof Node && !area.current?.contains(event.target)) setSelected(null);
    });
    const escape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== 'Escape' || (!pickup.current && !selected)) return;
        interrupt();
        if (selected) restoreFocus(selected);
        else if (drag) restoreFocus(drag.item);
    });
    useEffect(() => {
        const board = area.current!;
        const checkTouches = (event: TouchEvent) => {
            if (event.touches.length > 1) interrupt();
        };
        board.addEventListener('touchmove', touchMove, { passive: false });
        document.addEventListener('touchstart', checkTouches);
        document.addEventListener('keydown', escape);
        document.addEventListener('pointerdown', outside);
        window.addEventListener('blur', interrupt);
        return () => {
            release();
            board.removeEventListener('touchmove', touchMove);
            document.removeEventListener('touchstart', checkTouches);
            document.removeEventListener('keydown', escape);
            document.removeEventListener('pointerdown', outside);
            window.removeEventListener('blur', interrupt);
        };
    }, [area]);

    return {
        drag,
        selected: selected?.kind === 'card' ? selected.number : undefined,
        layer,
        handle,
        bindings: {
            ref: area,
            onClickCapture: tap,
            onScroll: scrolled,
            onPointerMove: move,
            onPointerUp: end,
            onPointerCancel: cancel,
            onTouchEnd: end,
            onTouchCancel: cancel,
        },
    };
}
