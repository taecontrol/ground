import { Link } from '@inertiajs/react';
import { forwardRef } from 'react';
import { cn } from '@/lib/cn';

export function Mark({ className }: { className?: string }) {
    return (
        <svg
            className={className}
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            fill="currentColor"
            aria-hidden="true"
        >
            <path d="M1 9a1.5 1.5 0 0 1 2.17-1.34L9 10.58V29l-5.79-2.89A4 4 0 0 1 1 22.53Z" />
            <path d="M13 10a6 6 0 0 1 2.67-5L19.5 2.45A1.6 1.6 0 0 1 22 3.78V18a7 7 0 0 1-2.8 5.6L13 28.25Z" />
            <path d="M26 10.5 29 9a1.38 1.38 0 0 1 2 1.24V22a4 4 0 0 1-3 3.88l-6 1.5A12 12 0 0 0 26 18Z" />
        </svg>
    );
}

export function Logo({ markClassName }: { markClassName?: string }) {
    return (
        <>
            <Mark className={markClassName} />
            <span>Ground</span>
        </>
    );
}

const wordmark = cn(
    'flex items-center gap-[7px] text-[22px] leading-[1.3] font-extrabold tracking-[-0.032em]',
    'max-md:gap-1.5 max-md:text-[19px]',
);

const mark = 'w-[29px] max-md:w-[25px]';

export const Brand = forwardRef<HTMLDivElement, { shadowed?: boolean }>(function Brand({ shadowed = false }, ref) {
    return (
        <div
            className={cn(
                wordmark,
                'select-none data-moving:relative data-moving:z-1 data-moving:*:absolute data-moving:*:[text-shadow:none]',
                shadowed && 'max-md:[text-shadow:0_1px_3px_var(--color-shade)]',
            )}
            ref={ref}
        >
            <Logo markClassName={mark} />
        </div>
    );
});

export function BrandLink({ className }: { className?: string }) {
    return (
        <Link href="/" prefetch className={cn(wordmark, 'rounded-small px-2.5 max-md:px-0', className)}>
            <Logo markClassName={cn(mark, 'text-blue max-md:w-[22px]')} />
        </Link>
    );
}
