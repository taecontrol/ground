import type { ReactNode } from 'react';
import { Drawing, Stack } from '@/components/brand/Drawings';
import { cn } from '@/lib/cn';

const names = {
    short: 'text-[clamp(76px,9.2vw,138px)] max-xs:text-[20vw] leading-none tracking-[-0.035em]',
    long: 'text-[clamp(30px,4.2vw,48px)] leading-[1.1] tracking-[-0.04em]',
    person: 'text-[clamp(44px,6vw,76px)] leading-[1.04] tracking-[-0.04em] max-md:text-[44px]',
};

const LONG_NAME = 14;

export function Entrance({
    compact = false,
    beside = false,
    children,
}: {
    compact?: boolean;
    beside?: boolean;
    children: ReactNode;
}) {
    return (
        <section
            data-entrance=""
            className={cn(
                'w-[min(100%,640px)] flex-none',
                beside && 'max-md:grid max-md:grid-cols-[75px_minmax(0,1fr)] max-md:items-center max-md:text-left',
            )}
        >
            <Drawing className={cn(compact && 'mb-5', beside && 'max-md:row-span-2 max-md:mb-0 max-md:-ml-3')}>
                <Stack
                    className={cn(
                        'text-field',
                        compact ? 'w-[140px]' : 'w-[156px] max-md:w-[138px] short:w-[94px] shallow:w-[78px]',
                        beside && 'max-md:w-[80px]',
                    )}
                />
            </Drawing>
            {children}
        </section>
    );
}

export function EntranceName({
    person = false,
    beside = false,
    children,
}: {
    person?: boolean;
    beside?: boolean;
    children: string;
}) {
    const size = person ? 'person' : children.length > LONG_NAME ? 'long' : 'short';

    return (
        <h1
            className={cn(
                'font-extrabold',
                names[size],
                !person && 'mx-auto w-fit max-w-full',
                beside && 'max-md:mx-0',
                beside && 'max-md:text-[34px]',
                beside && size === 'short' && 'md:text-[clamp(72px,7.5vw,100px)]',
            )}
        >
            {children}
        </h1>
    );
}

export const entranceAction = 'mx-auto max-w-[380px]';
