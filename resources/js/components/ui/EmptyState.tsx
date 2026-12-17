import type { ReactNode } from 'react';
import { Drawing, Sheets, Stack } from '@/components/brand/Drawings';
import { cn } from '@/lib/cn';

export function EmptyState({ title, layers, children }: { title: string; layers: 1 | 3; children?: ReactNode }) {
    return (
        <section
            className={
                'w-[min(100%,552px)] max-w-[428px] flex-none text-center ' +
                'group-data-arriving/inside:motion-safe:animate-[open_310ms_290ms_both]'
            }
        >
            <Drawing dotted>
                <Stack layers={layers} className="w-[146px] max-md:w-[132px]" />
            </Drawing>
            <h1 className="outline-none">{title}</h1>
            {children}
        </section>
    );
}

export function PaneEmptyState({ title, sheets, children }: { title: string; sheets: number; children?: ReactNode }) {
    return (
        <div className="[container-type:size] relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
            <div
                className={cn(
                    'relative flex min-h-full flex-none flex-col items-center justify-center overflow-clip',
                    'px-6 pt-7 pb-[10cqh] text-center max-md:px-4',
                )}
            >
                <div
                    aria-hidden="true"
                    className={cn(
                        'pointer-events-none absolute inset-0 -z-1 opacity-60 bg-dots',
                        '[mask-image:radial-gradient(ellipse_58%_58%_at_50%_35%,#0009_5%,#0006_48%,transparent_85%)]',
                    )}
                />
                <Sheets
                    count={sheets}
                    className="relative h-[clamp(145px,35cqh,330px)] max-w-[185%] max-md:h-[clamp(140px,32cqh,220px)]"
                />
                <div className="relative mt-[clamp(20px,4cqh,40px)] max-w-[620px]">
                    <h2
                        tabIndex={-1}
                        data-slot="empty-title"
                        className="text-[28px] leading-[1.25] font-bold tracking-[-0.024em] text-balance outline-none max-md:text-[24px]"
                    >
                        {title}
                    </h2>
                    {children}
                </div>
            </div>
        </div>
    );
}

export const emptyStateText = 'mx-auto mt-2.5 max-w-[390px] text-balance max-md:text-[15px]';
