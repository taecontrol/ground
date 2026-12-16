import type { ReactNode } from 'react';
import { Drawing, Stack } from '@/components/brand/Drawings';
import { cn } from '@/lib/cn';

const names = {
    short: 'text-[clamp(76px,9.2vw,138px)] leading-none tracking-[-0.035em]',
    long: 'text-[clamp(30px,4.2vw,48px)] leading-[1.1] tracking-[-0.04em]',
    person: 'text-[clamp(44px,6vw,76px)] leading-[1.04] tracking-[-0.04em] max-md:text-[44px]',
};

const LONG_NAME = 14;

export function Entrance({ compact = false, children }: { compact?: boolean; children: ReactNode }) {
    return (
        <section className="w-[min(100%,640px)] flex-none">
            <Drawing className={cn(compact && 'mb-5')}>
                <Stack
                    className={cn(
                        'text-[#122ba3]',
                        compact ? 'w-[140px] max-md:w-[140px]' : 'w-[156px] max-md:w-[138px]',
                    )}
                />
            </Drawing>
            {children}
        </section>
    );
}

export function EntranceName({ person = false, children }: { person?: boolean; children: string }) {
    const size = person ? 'person' : children.length > LONG_NAME ? 'long' : 'short';

    return <h1 className={cn('font-[655]', names[size])}>{children}</h1>;
}

export const entranceAction = 'mx-auto max-w-[380px]';
