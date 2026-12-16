import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Title({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
    return (
        <h1
            id={id}
            className={cn('text-[clamp(32px,4.4vw,48px)] leading-[1.07] font-semibold tracking-[-0.035em]', className)}
        >
            {children}
        </h1>
    );
}

export function Domain({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <p
            className={cn(
                'mb-4 font-mono text-[16px] font-normal wrap-anywhere text-sky max-md:text-[15px]',
                className,
            )}
        >
            {children}
        </p>
    );
}
