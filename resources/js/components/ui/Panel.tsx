import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { usePhoneWidth } from '@/lib/viewport';
import { Dialog } from './Dialog';
import { IconButton } from './IconButton';

interface Props {
    title: string;
    context: string;
    onBack?: () => void;
    onClose: () => void;
    children: ReactNode;
}

export function Panel({ title, context, onBack, onClose, children }: Props) {
    const { copy } = useLocale();
    const phone = usePhoneWidth();
    const heading = useId();
    const panel = useRef<HTMLElement>(null);

    useLayoutEffect(() => {
        panel.current?.querySelector('h2')?.focus({ preventScroll: true });
    }, [title, phone]);

    if (phone) {
        return (
            <Dialog title={title} subtitle={context} align="start" onBack={onBack} onClose={onClose}>
                <div className="mt-3">{children}</div>
            </Dialog>
        );
    }

    return (
        <section
            ref={panel}
            aria-labelledby={heading}
            className={cn(
                'flex w-[min(42%,410px)] min-w-0 flex-none flex-col border-l border-rule bg-surface text-left',
                'motion-safe:animate-[dock_180ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
            )}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    (onBack ?? onClose)();
                }
            }}
        >
            <div className="flex flex-none items-center gap-[8px] px-[24px] pt-4 pb-2">
                {onBack && (
                    <IconButton
                        icon="back"
                        label={copy.back}
                        className="-ml-[8px] size-[40px] touch-target:size-[44px]"
                        onClick={onBack}
                    />
                )}
                <h2
                    id={heading}
                    tabIndex={-1}
                    className="min-w-0 flex-1 text-[21px] leading-tight font-bold tracking-[-0.025em] wrap-anywhere outline-none"
                >
                    {title}
                </h2>
                <IconButton
                    icon="close"
                    label={copy.close}
                    className="-mr-[8px] size-[40px] touch-target:size-[44px]"
                    iconClassName="size-[22px]"
                    onClick={onClose}
                />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-[24px] pt-1 pb-6">{children}</div>
        </section>
    );
}
