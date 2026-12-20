import { Link } from '@inertiajs/react';
import { Button as Pressable, type ButtonProps } from '@ui-sdk/react/button';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const pressable =
    'inline-flex items-center justify-center gap-[9px] rounded-button font-semibold leading-[1.35]';

const variants = {
    outsideOutline:
        'border-sky bg-transparent text-white enabled:hover:bg-field disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    primary: 'bg-blue text-white hover:bg-field',
    secondary: 'bg-transparent text-ink hover:bg-hover',
    soft: 'bg-sky font-semibold text-deep hover:bg-selected',
    outline: 'border-rule bg-white text-ink hover:bg-tint',
    danger: 'bg-red text-white hover:bg-red hover:brightness-90',
    ghost: 'bg-transparent text-sub hover:bg-tint',
    plain: 'justify-start border-0 bg-white text-ink hover:bg-[color-mix(in_srgb,var(--color-ink)_5%,white)]',
    outside:
        'border-0 px-3.5 py-0 text-[16px] text-sky enabled:hover:bg-field enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    link: 'text-blue hover:bg-hover',
};

const sizes = {
    sm: 'min-h-[30px]',
    md: 'min-h-[34px]',
};

interface Props extends Omit<ButtonProps, 'className' | 'children' | 'render'> {
    variant?: keyof typeof variants;
    size?: keyof typeof sizes | 'lg';
    href?: string;
    over?: boolean;
    className?: string;
    children: ReactNode;
}

export function Button({ variant = 'secondary', size = 'md', href, over, className, children, ...props }: Props) {
    const compact =
        variant !== 'outside' && variant !== 'outsideOutline' && variant !== 'outline' && variant !== 'plain';
    const classes = cn(
        pressable,
        'aria-busy:opacity-75',
        size === 'lg'
            ? 'min-h-11 gap-2 px-[9px] text-[15px] [&>svg]:size-4'
            : compact
              ? [
                    sizes[size],
                    'gap-[5px] rounded-small px-[9px] text-[14px] leading-[1.3] font-medium [&>svg]:size-4',
                    'max-md:relative max-md:my-[5px] max-md:min-h-[34px] max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-[5px]',
                ]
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
