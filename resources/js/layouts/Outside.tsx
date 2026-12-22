import { forwardRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Brand } from '@/components/brand/Brand';
import { Plates } from '@/components/brand/Drawings';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { clock } from '@/lib/dates';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { cn } from '@/lib/cn';
import { NOBODY, useHistoryOf } from '@/lib/history';
import { useSystemBars } from '@/lib/systemBars';

const SUNK_PIXELS = [0, 18, 46, 74];

interface Props {
    scene: 'start' | 'steps' | 'return';
    sunk?: 0 | 1 | 2 | 3;
    brandless?: boolean;
    deadline?: string;
    brandRef?: Ref<HTMLDivElement>;
    children: ReactNode;
}

export const Outside = forwardRef<HTMLDivElement, Props>(function Outside(
    { scene, sunk = 0, brandless = false, brandRef, deadline, children },
    ref,
) {
    const { copy } = useLocale();
    useHistoryOf(NOBODY);
    useSystemBars();

    return (
        <div
            data-scene={scene}
            className={cn(
                'relative isolate grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)]',
                'grid-rows-[env(safe-area-inset-top)_auto_minmax(0,1fr)_env(safe-area-inset-bottom)]',
                deadline && 'grid-rows-[env(safe-area-inset-top)_auto_minmax(0,1fr)_auto_env(safe-area-inset-bottom)]',
                "pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] before:content-[''] after:content-['']",
                '[container-type:size] overflow-clip bg-ocean text-white [--color-focus:#fff694]',
                'data-leaving:motion-safe:animate-[fade-out_150ms_ease-in_both]',
            )}
            style={{ '--sunk': `${SUNK_PIXELS[sunk]}px` } as CSSProperties}
            ref={ref}
        >
            <Plates />
            <header className="flex items-center justify-between px-7 py-5 max-md:px-4 max-md:py-2.5 short:max-xs:py-1.5 shallow:py-1">
                {!brandless && <Brand ref={brandRef} shadowed={scene !== 'start'} />}
                <LanguageSwitch surface="outside" />
            </header>
            <main
                tabIndex={-1}
                className={cn(
                    'flex flex-col items-center overflow-auto px-6 pt-4 pb-[clamp(24px,10cqh,92px)] text-center outline-none',
                    "before:flex-1 before:content-[''] after:flex-[1.07] after:content-['']",
                    'max-md:px-[22px] max-md:pb-11 short:max-xs:py-2 shallow:py-2',
                    deadline &&
                        'max-lg:py-1.5 max-lg:before:h-[clamp(0px,30cqh-178px,160px)] max-lg:before:flex-initial shallow:py-1',
                    'has-data-approval:before:h-[clamp(0px,20cqh-126px,120px)] has-data-approval:before:flex-none',
                    'has-data-snug:pb-3.5 max-md:has-data-snug:pb-3.5',
                    'short:has-data-crowded:py-1.5 max-md:short:has-data-crowded:py-1.5',
                )}
            >
                {children}
            </main>
            {deadline && (
                <footer className="flex items-center justify-center gap-2 px-3 pt-2 pb-7 text-center text-[15px] font-medium text-sky short:py-2">
                    <Icon name="clock" className="size-[17px]" />
                    <time dateTime={deadline}>{fill(copy.finishBy, { time: clock(deadline) })}</time>
                </footer>
            )}
        </div>
    );
});
