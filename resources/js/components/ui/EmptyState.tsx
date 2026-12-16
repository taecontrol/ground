import type { ReactNode } from 'react';
import { Drawing, Stack } from '@/components/brand/Drawings';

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
            <h1>{title}</h1>
            {children}
        </section>
    );
}

export const emptyStateText = 'mx-auto mt-2.5 max-w-[390px] text-balance max-md:text-[15px]';
