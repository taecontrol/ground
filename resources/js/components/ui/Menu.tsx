import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { actionSize, pressable, segmentSize } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { useCloseRequest } from '@/lib/closeRequest';

type Choose = (action: () => void) => () => void;

interface Props {
    id: string;
    label: string;
    opens?: string;
    trigger?: ReactNode;
    wide?: boolean;
    floating?: boolean;
    segment?: boolean;
    footer?: (choose: Choose) => ReactNode;
    onOpenChange?: (open: boolean) => void;
    children: (choose: Choose, close: () => void) => ReactNode;
}

const EDGE = 8;
const GAP = 4;

function roomAround(button: Element) {
    let pane = button.parentElement;
    while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) {
        pane = pane.parentElement;
    }
    const box = pane?.getBoundingClientRect();
    const place = button.getBoundingClientRect();
    const top = Math.max(box?.top ?? 0, 0) + EDGE;
    const bottom = Math.min(box?.bottom ?? window.innerHeight, window.innerHeight) - EDGE;

    return { pane, above: place.top - top - GAP, below: bottom - place.bottom - GAP };
}

export function Menu({
    id,
    label,
    opens,
    trigger: shown,
    wide = false,
    segment = false,
    floating = segment,
    footer,
    onOpenChange,
    children,
}: Props) {
    const [open, setVisible] = useState(false);

    function setOpen(next: boolean) {
        if (next === open) return;
        setVisible(next);
        onOpenChange?.(next);
    }

    const dismiss = useEffectEvent(() => setOpen(false));
    useCloseRequest(open, () => setOpen(false));
    const [upward, setUpward] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const box = popup.current;
        const button = trigger.current;
        if (!open || !box || !button) {
            return;
        }
        if (floating) {
            return autoUpdate(button, box, () => {
                const padding = {
                    top: EDGE,
                    bottom: 12,
                    left: 12,
                    right: 12,
                };
                void computePosition(button, box, {
                    strategy: 'fixed',
                    placement: segment ? 'bottom' : 'bottom-start',
                    middleware: [
                        offset(GAP),
                        flip({ padding, crossAxis: false }),
                        shift({ padding }),
                        size({
                            padding,
                            apply: ({ availableHeight }) => {
                                box.style.maxHeight = Math.min(420, availableHeight) + 'px';
                            },
                        }),
                    ],
                }).then(({ x, y }) => {
                    Object.assign(box.style, { left: x + 'px', top: y + 'px' });
                });
            });
        }
        box.style.translate = '';
        const { left, height } = box.getBoundingClientRect();
        if (left < EDGE) {
            box.style.translate = `${EDGE - left}px 0`;
        }
        const { pane, above, below } = roomAround(button);
        const fitsAbove = height > below && above >= height;
        setUpward(fitsAbove);
        if (!fitsAbove && height > below) {
            pane?.scrollBy({ top: height - below });
        }
    }, [open, floating, segment]);

    useEffect(() => {
        if (!open) {
            return;
        }
        const closeOutside = (event: Event) => {
            if (menu.current && !event.composedPath().includes(menu.current)) {
                dismiss();
            }
        };
        document.addEventListener('click', closeOutside);
        document.addEventListener('focusin', closeOutside);
        return () => {
            document.removeEventListener('click', closeOutside);
            document.removeEventListener('focusin', closeOutside);
        };
    }, [open]);

    function close() {
        if (popup.current?.hidden) return;
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    }

    const choose: Choose = (action) => () => {
        close();
        action();
    };

    function step(by: number) {
        const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? (by > 0 ? 0 : items.length - 1) : (at + by + items.length) % items.length;
        items[next]?.focus();
    }

    return (
        <div
            ref={menu}
            className="relative flex-none"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && open) {
                    event.stopPropagation();
                    setOpen(false);
                    trigger.current?.focus({ preventScroll: true });
                }
                if (segment || event.target instanceof HTMLInputElement) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    setOpen(true);
                    const by = event.key === 'ArrowDown' ? 1 : -1;
                    window.requestAnimationFrame(() => step(by));
                }
            }}
        >
            <button
                ref={trigger}
                type="button"
                data-opens={opens}
                aria-haspopup={segment ? undefined : 'menu'}
                aria-expanded={open}
                aria-controls={id}
                aria-label={label}
                className={cn(
                    pressable,
                    'text-sub hover:bg-tint aria-expanded:bg-sky aria-expanded:text-blue',
                    segment
                        ? [
                              segmentSize,
                              'group/segment relative w-8 rounded-l-none rounded-r-small bg-surface text-blue before:absolute before:left-0 before:h-4 before:border-l before:border-rule hover:bg-sky',
                          ]
                        : shown
                          ? [actionSize, 'gap-1.5 px-2.5 text-[14px] font-medium']
                          : 'size-10 max-md:size-11',
                )}
                onClick={() => setOpen(!open)}
            >
                {segment ? (
                    <Icon
                        name="expand"
                        className="size-[18px] group-aria-expanded/segment:rotate-180 motion-safe:transition-transform"
                    />
                ) : (
                    (shown ?? <Icon name="more" className="size-6" />)
                )}
            </button>
            <div
                ref={popup}
                id={id}
                role={floating ? undefined : 'menu'}
                aria-label={floating ? undefined : label}
                hidden={!open}
                className={cn(
                    'max-w-[calc(100vw-24px)] rounded-[19px] border border-edge bg-raised p-1.5',
                    floating
                        ? 'fixed top-0 left-0 z-20 flex flex-col overflow-y-auto'
                        : ['absolute right-0 z-2', upward ? 'bottom-full mb-1' : 'top-full mt-1'],
                    segment
                        ? 'w-[246px] rounded-field'
                        : floating
                          ? 'w-[max(276px,17.25rem)]'
                          : wide
                            ? 'max-h-[min(420px,60dvh)] w-[360px] overflow-y-auto'
                            : 'w-[252px]',
                    'shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]',
                    open && 'motion-safe:animate-[open_150ms_both]',
                )}
            >
                {floating ? (
                    <div
                        role={segment ? 'group' : 'menu'}
                        aria-label={label}
                        className={cn('flex flex-col', !segment && 'min-h-12')}
                    >
                        {children(choose, close)}
                    </div>
                ) : (
                    children(choose, close)
                )}
                {footer?.(choose)}
            </div>
        </div>
    );
}

const action = cn(
    pressable,
    'w-full justify-start gap-[11px] p-[11px] text-left text-[15px] font-medium hover:bg-hover max-md:min-h-11',
);

interface ActionProps {
    icon: IconName;
    onClick: () => void;
    danger?: boolean;
    children: ReactNode;
}

export function MenuAction({ icon, onClick, danger = false, children }: ActionProps) {
    return (
        <button
            type="button"
            role="menuitem"
            className={cn(action, danger && 'text-red hover:bg-blush')}
            onClick={onClick}
        >
            <Icon name={icon} className={danger ? undefined : 'text-sub'} />
            {children}
        </button>
    );
}

interface LinkProps {
    icon: IconName;
    href: string;
    download?: string;
    onClick: () => void;
    children: ReactNode;
}

export function MenuLink({ icon, href, download, onClick, children }: LinkProps) {
    const opens = download === undefined ? { target: '_blank', rel: 'noreferrer' } : { download };

    return (
        <a role="menuitem" href={href} {...opens} className={action} onClick={onClick}>
            <Icon name={icon} className="text-sub" />
            {children}
        </a>
    );
}

export function MenuEntry({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            role="menuitem"
            className={cn(pressable, 'w-full flex-col items-stretch gap-0.5 px-[11px] py-2 text-left hover:bg-hover')}
            onClick={onClick}
        >
            {children}
        </button>
    );
}

export function MenuDivider() {
    return <div className="mx-2 my-1 border-t border-rule" />;
}
