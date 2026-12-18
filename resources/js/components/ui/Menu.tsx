import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';

type Choose = (action: () => void) => () => void;

interface Props {
    id: string;
    label: string;
    opens?: string;
    trigger?: ReactNode;
    wide?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: (choose: Choose) => ReactNode;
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

export function Menu({ id, label, opens, trigger: shown, wide = false, onOpenChange, children }: Props) {
    const [open, setVisible] = useState(false);

    function setOpen(next: boolean) {
        if (next === open) return;
        setVisible(next);
        onOpenChange?.(next);
    }

    const dismiss = useEffectEvent(() => setOpen(false));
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
    }, [open]);

    useEffect(() => {
        if (!open) {
            return;
        }
        const closeOutside = (event: Event) => {
            if (!menu.current?.contains(event.target as Node)) {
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

    const choose: Choose = (action) => () => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
        action();
    };

    function step(by: number) {
        const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? (by > 0 ? 0 : items.length - 1) : (at + by + items.length) % items.length;
        items[next]?.focus({ preventScroll: true });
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
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={id}
                aria-label={label}
                className={cn(
                    pressable,
                    'text-sub hover:bg-tint aria-expanded:bg-sky aria-expanded:text-blue',
                    shown ? 'h-10 gap-1.5 px-2.5 text-[14px] font-medium max-md:h-11' : 'size-10 max-md:size-11',
                )}
                onClick={() => setOpen(!open)}
            >
                {shown ?? <Icon name="more" className="size-6" />}
            </button>
            <div
                ref={popup}
                id={id}
                role="menu"
                aria-label={label}
                hidden={!open}
                className={cn(
                    'absolute right-0 z-2 max-w-[calc(100vw-24px)] rounded-[19px] border border-edge bg-white p-1.5',
                    upward ? 'bottom-full mb-1' : 'top-full mt-1',
                    wide ? 'max-h-[min(420px,60dvh)] w-[360px] overflow-y-auto' : 'w-[252px]',
                    'shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]',
                    open && 'motion-safe:animate-[open_150ms_both]',
                )}
            >
                {children(choose)}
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
