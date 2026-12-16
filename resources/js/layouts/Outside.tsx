import { forwardRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Brand } from '@/components/brand/Brand';
import { Plates } from '@/components/brand/Drawings';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { cn } from '@/lib/cn';
import { NOBODY, useHistoryOf } from '@/lib/history';

const SUNK_PIXELS = [0, 18, 46, 74];

interface Props {
    scene: 'start' | 'steps' | 'return';
    sunk?: 0 | 1 | 2 | 3;
    brandless?: boolean;
    brandRef?: Ref<HTMLDivElement>;
    children: ReactNode;
}

export const Outside = forwardRef<HTMLDivElement, Props>(function Outside(
    { scene, sunk = 0, brandless = false, brandRef, children },
    ref,
) {
    useHistoryOf(NOBODY);

    return (
        <div
            data-scene={scene}
            className={cn(
                'relative isolate grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]',
                '[container-type:size] overflow-clip bg-ocean text-white [--color-focus:#fff694]',
                'data-leaving:motion-safe:animate-[fade-out_150ms_ease-in_both]',
            )}
            style={{ '--sunk': `${SUNK_PIXELS[sunk]}px` } as CSSProperties}
            ref={ref}
        >
            <Plates />
            <header className="flex items-center justify-between px-7 py-5 max-md:px-4 max-md:py-2.5">
                {!brandless && <Brand ref={brandRef} shadowed={scene !== 'start'} />}
                <LanguageSwitch surface="outside" />
            </header>
            <main
                tabIndex={-1}
                className={cn(
                    'flex flex-col items-center overflow-auto px-6 pt-4 pb-[clamp(24px,10cqh,92px)] text-center outline-none',
                    "before:flex-1 before:content-[''] after:flex-[1.07] after:content-['']",
                    'max-md:px-[22px] max-md:pb-11',
                    'has-data-snug:pb-3.5 max-md:has-data-snug:pb-3.5',
                    'short:has-data-crowded:py-1.5 max-md:short:has-data-crowded:py-1.5',
                )}
            >
                {children}
            </main>
        </div>
    );
});
