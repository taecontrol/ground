import { Link } from '@inertiajs/react';
import { Button as Pressable, type ButtonProps } from '@ui-sdk/react/button';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const pressable =
    'inline-flex items-center justify-center gap-[9px] rounded-button font-semibold leading-[1.35]';

const variants = {
    outsideOutline:
        'border-sky bg-transparent text-white enabled:hover:bg-field disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    primary: 'bg-action text-white hover:bg-action-hover',
    secondary: 'bg-transparent text-ink hover:bg-hover',
    soft: 'bg-sky font-semibold text-deep hover:bg-selected',
    field: 'border-rule bg-surface text-ink hover:bg-tint',
    outline: 'bg-surface text-ink inset-ring-1 inset-ring-rule hover:bg-tint',
    danger: 'bg-danger text-white hover:brightness-90',
    ghost: 'bg-transparent text-sub hover:bg-tint',
    plain: 'justify-start border-0 bg-surface text-ink hover:bg-[color-mix(in_srgb,var(--color-ink)_5%,var(--color-surface))]',
    outside:
        'border-0 px-3.5 py-0 text-[16px] text-sky enabled:hover:bg-field enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    link: 'text-blue hover:bg-hover',
};

const touchTarget =
    'touch-target:relative touch-target:min-w-[44px] touch-target:after:absolute touch-target:after:inset-x-0 touch-target:after:top-1/2 touch-target:after:h-[44px] touch-target:after:-translate-y-1/2';

export const actionSize = cn(touchTarget, 'min-h-[34px] touch-target:my-[5px]');
export const segmentSize = cn(touchTarget, 'min-h-[30px]');

interface Props extends Omit<ButtonProps, 'className' | 'children' | 'render'> {
    variant?: keyof typeof variants;
    href?: string;
    over?: boolean;
    className?: string;
    children: ReactNode;
}

export function Button({ variant = 'secondary', href, over, className, children, ...props }: Props) {
    const compact = variant !== 'outside' && variant !== 'outsideOutline' && variant !== 'field' && variant !== 'plain';
    const classes = cn(
        pressable,
        'aria-busy:opacity-75',
        compact
            ? [actionSize, 'gap-[5px] rounded-small px-[9px] text-[14px] leading-[1.3] font-medium [&>svg]:size-4']
            : 'min-h-11 border px-[17px] py-2.5 text-[15px]',
        variants[variant],
        className,
    );

    if (href !== undefined) {
        return (
            <Link href={href} as="button" prefetch preserveState={over} preserveScroll={over} className={classes}>
                {children}
            </Link>
        );
    }

    return (
        <Pressable className={classes} {...props}>
            {children}
        </Pressable>
    );
}
