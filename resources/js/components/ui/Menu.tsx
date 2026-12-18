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

export function Menu({ id, label, opens, trigger: shown, wide = false, onOpenChange, children }: Props) {
    const [open, setVisible] = useState(false);

    function setOpen(next: boolean) {
        if (next === open) return;
        setVisible(next);
        onOpenChange?.(next);
    }

    const dismiss = useEffectEvent(() => setOpen(false));
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const box = popup.current;
        if (!open || !box) {
            return;
        }
        box.style.translate = '';
        const { left } = box.getBoundingClientRect();
        if (left < 8) {
            box.style.translate = `${8 - left}px 0`;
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
                    'absolute top-full right-0 z-2 mt-1 max-w-[calc(100vw-24px)] rounded-[19px] border border-edge bg-white p-1.5',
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

export function MenuAction({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            role="menuitem"
            className={cn(
                pressable,
                'w-full justify-start gap-[11px] p-[11px] text-left text-[15px] font-medium hover:bg-hover',
            )}
            onClick={onClick}
        >
            <Icon name={icon} className="text-sub" />
            {children}
        </button>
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
