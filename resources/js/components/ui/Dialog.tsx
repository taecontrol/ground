import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { prefersMotion } from '@/lib/motion';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { IconButton } from './IconButton';
import type { IconName } from './Icon';

const widths = {
    search: 'w-[690px] overflow-hidden open:flex open:flex-col md:mt-[clamp(14px,16dvh,200px)] md:max-h-[calc(84dvh-20px)] max-md:h-[calc(100dvh-14px-env(safe-area-inset-top))]',
    text: 'w-[428px]',
    form: 'w-[476px]',
    list: cn(
        'w-[790px] overflow-hidden open:flex open:flex-col md:mt-[max(5dvh,calc(50dvh-410px))]',
        'max-md:h-[calc(100dvh-14px-env(safe-area-inset-top))] md:max-h-[min(780px,calc(100dvh-10dvh))]',
    ),
};

interface Props {
    title: string;
    subtitle?: string;
    icon?: IconName;
    align?: 'center' | 'start';
    width?: keyof typeof widths;
    clearsClose?: boolean;
    described?: boolean;
    staysOpen?: boolean;
    onBack?: () => void;
    onClose: () => void;
    children: ReactNode;
}

const DIALOG_TITLE = 'purpose';
const DIALOG_EFFECT = 'effect';

export function Dialog({
    title,
    subtitle,
    icon,
    align = 'center',
    width = 'text',
    clearsClose = false,
    described = false,
    staysOpen = false,
    onBack,
    onClose,
    children,
}: Props) {
    const { copy } = useLocale();
    const dialog = useRef<HTMLDialogElement>(null);
    const start = align === 'start';
    const list = width === 'list';
    const search = width === 'search';

    useLayoutEffect(() => {
        const node = dialog.current;
        const previous = document.activeElement;
        const selection =
            search && previous instanceof HTMLElement && previous.isContentEditable ? window.getSelection() : null;
        const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
        node?.showModal();
        return () => {
            node?.close();
            if (range && previous === document.activeElement && previous?.contains(range.commonAncestorContainer)) {
                selection?.removeAllRanges();
                selection?.addRange(range);
            }
        };
    }, [search]);

    useLayoutEffect(() => {
        if (!search) dialog.current?.querySelector('h2')?.focus({ preventScroll: true });
    }, [search, title]);

    return (
        <dialog
            className={cn(
                'm-auto max-h-[calc(100dvh-40px)] max-w-[calc(100%-40px)] rounded-pane border-0 bg-raised p-0',
                widths[width],
                'wrap-anywhere text-ink shadow-[0_18px_58px_#152a5030,0_2px_6px_#182b4710]',
                '[--color-focus:var(--color-ink)] [--inset:32px] backdrop:bg-scrim',
                'motion-safe:open:animate-[open_150ms_ease-out_both]',
                'motion-safe:open:backdrop:animate-[veil_150ms_ease-out_both]',
                'max-md:mt-auto max-md:mb-0 max-md:max-h-[calc(100dvh-14px-env(safe-area-inset-top))] max-md:w-[min(100%,510px)] max-md:max-w-full',
                'max-md:rounded-b-none max-md:pb-[env(safe-area-inset-bottom)] max-md:[--inset:22px]',
                start ? 'text-left' : 'text-center',
            )}
            ref={dialog}
            aria-label={search ? title : undefined}
            aria-labelledby={search ? undefined : DIALOG_TITLE}
            aria-describedby={described ? DIALOG_EFFECT : undefined}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === dialog.current && !staysOpen) {
                    onClose();
                }
            }}
        >
            {!staysOpen && <Grabber onClose={onClose} />}
            {search ? (
                children
            ) : (
                <>
                    <div
                        className={cn(
                            'relative px-(--inset) pt-(--inset) max-md:pt-[26px]',
                            list ? 'flex-none pb-4' : 'pb-[18px]',
                        )}
                    >
                        {icon && (
                            <Avatar
                                icon={icon}
                                className="mx-auto mb-[15px] size-[62px] text-[21px] max-md:size-[62px] max-md:text-[21px]"
                                iconClassName="size-[29px]"
                            />
                        )}
                        <h2
                            id={DIALOG_TITLE}
                            tabIndex={-1}
                            className={cn(
                                'text-[25px] leading-[1.2] font-bold tracking-[-0.025em] text-balance outline-none max-md:text-[23px]',
                                start && 'pr-9',
                                clearsClose && 'px-[35px]',
                                onBack && 'pl-11',
                            )}
                        >
                            {title}
                        </h2>
                        {subtitle && <p className={cn('mt-1 text-[15px]', onBack && 'pl-11')}>{subtitle}</p>}
                        {onBack && (
                            <IconButton
                                icon="back"
                                label={copy.back}
                                className={cn(
                                    'absolute top-[25px] left-4 size-11 rounded-button max-md:top-[18px] max-md:left-2.5',
                                    'hover:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-surface))]',
                                )}
                                onClick={() => onBack()}
                            />
                        )}
                        <IconButton
                            icon="close"
                            label={copy.close}
                            className={cn(
                                'absolute top-[25px] right-4 size-11 rounded-button max-md:top-[18px] max-md:right-2.5',
                                start && 'hover:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-surface))]',
                            )}
                            iconClassName="size-[22px]"
                            onClick={() => onClose()}
                        />
                        {!list && children}
                    </div>
                    {list && children}
                </>
            )}
        </dialog>
    );
}

const LET_GO_PX = 110;
const FLICK_PX_PER_MS = 0.5;

function Grabber({ onClose }: { onClose: () => void }) {
    const held = useRef<{ sheet: HTMLElement; from: number; at: number } | null>(null);

    function pull(event: PointerEvent) {
        if (held.current) {
            held.current.sheet.style.translate = `0 ${Math.max(0, event.clientY - held.current.from)}px`;
        }
    }

    function letGo(event: PointerEvent) {
        if (!held.current) return;
        const { sheet, from, at } = held.current;
        const pulled = event.clientY - from;
        const speed = pulled / Math.max(1, event.timeStamp - at);
        const place = sheet.style.translate;
        held.current = null;
        sheet.style.translate = '';
        if (event.type === 'pointerup' && (pulled > LET_GO_PX || (pulled > 24 && speed > FLICK_PX_PER_MS))) {
            onClose();
        } else if (pulled > 0 && prefersMotion()) {
            sheet.animate([{ translate: place }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' });
        }
    }

    return (
        <div
            aria-hidden="true"
            className="absolute inset-x-16 top-0 z-1 h-[26px] cursor-grab touch-none before:absolute before:top-2 before:left-1/2 before:h-[5px] before:w-9 before:-translate-x-1/2 before:rounded-full before:bg-edge before:content-[''] md:hidden"
            onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                held.current = {
                    sheet: event.currentTarget.closest('dialog')!,
                    from: event.clientY,
                    at: event.timeStamp,
                };
            }}
            onPointerMove={pull}
            onPointerUp={letGo}
            onPointerCancel={letGo}
        />
    );
}

export function DialogActions({ className, children }: { className?: string; children: ReactNode }) {
    return <div className={cn('mt-[23px] flex flex-wrap items-center justify-end gap-2', className)}>{children}</div>;
}

export function DialogSubject({ className, children }: { className?: string; children: ReactNode }) {
    return <div className={cn('mt-2', className)}>{children}</div>;
}

export const dialogSubjectName = 'block text-[17px] leading-[1.32] font-semibold tracking-[-0.012em] text-balance';

export const dialogNote = 'mt-[7px] text-ink';

export const dialogDetail = 'mt-[5px] text-[15px] max-md:text-[14px]';

export function DialogEffect({ className, children }: { className?: string; children: string }) {
    return (
        <p id={DIALOG_EFFECT} className={cn('mt-[19px] leading-[1.45] text-balance max-md:text-[15px]', className)}>
            {children}
        </p>
    );
}

interface ChoicesProps {
    label: string;
    onConfirm: () => Promise<void>;
    onCancel: () => void;
}

export function Choices({ label, onConfirm, onCancel }: ChoicesProps) {
    const { copy } = useLocale();

    return (
        <DialogActions>
            <Button variant="ghost" onClick={() => onCancel()}>
                {copy.cancel}
            </Button>
            <Button variant="danger" pendingAnnouncement={label} onClick={onConfirm}>
                {label}
            </Button>
        </DialogActions>
    );
}

export function useDialogFocus(view: string) {
    useLayoutEffect(() => {
        const field = document.querySelector<HTMLInputElement>('dialog input:not([type=radio])');
        const target = field ?? document.getElementById(DIALOG_TITLE);
        target?.focus({ preventScroll: true });
        field?.select();
        target?.closest('dialog')?.scrollTo(0, 0);
    }, [view]);
}

export function ScreenDialog({
    title,
    onClose,
    children,
    full = false,
}: Pick<Props, 'title' | 'onClose' | 'children'> & { full?: boolean }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);
    return (
        <dialog
            ref={dialog}
            aria-label={title}
            className={cn(
                'm-auto hidden h-dvh max-h-none w-full max-w-none flex-col border-0 bg-surface p-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-ink backdrop:bg-night/40 open:flex motion-safe:animate-[open_200ms_ease-out_both]',
                !full &&
                    'min-[998px]:h-[90dvh] min-[998px]:w-[90vw] min-[998px]:max-w-[1180px] min-[998px]:rounded-pane',
            )}
            onKeyDown={(event) => event.stopPropagation()}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
        >
            {children}
        </dialog>
    );
}
