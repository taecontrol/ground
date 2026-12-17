import { Link } from '@inertiajs/react';
import { Button as Pressable, type ButtonProps } from '@ui-sdk/react/button';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const pressable =
    'inline-flex items-center justify-center gap-[9px] rounded-button font-semibold leading-[1.35]';

const variants = {
    outsideOutline:
        'border-sky bg-transparent text-white enabled:hover:bg-field disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    primary: 'border-transparent bg-blue text-white hover:bg-field',
    secondary: 'border-rule bg-tint text-ink hover:bg-canvas',
    outline: 'border-rule bg-white text-ink hover:bg-tint',
    danger: 'border-transparent bg-red text-white hover:bg-red hover:brightness-90',
    ghost: 'border-transparent bg-transparent text-sub hover:bg-tint',
    plain: 'justify-start border-0 bg-white text-ink hover:bg-[color-mix(in_srgb,var(--color-ink)_5%,white)]',
    outside:
        'border-0 px-3.5 py-0 text-[16px] text-sky enabled:hover:bg-field enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
    link: 'border-0 px-3.5 py-0 text-blue hover:bg-tint',
};

const sizes = {
    sm: 'min-h-10 px-[13px] py-2 text-[14px]',
    md: 'min-h-11 px-[17px] py-2.5 text-[15px]',
};

interface Props extends Omit<ButtonProps, 'className' | 'children' | 'render'> {
    variant?: keyof typeof variants;
    size?: keyof typeof sizes;
    href?: string;
    over?: boolean;
    className?: string;
    children: ReactNode;
}

export function Button({ variant = 'secondary', size = 'md', href, over, className, children, ...props }: Props) {
    const classes = cn(pressable, 'border aria-busy:opacity-75', sizes[size], variants[variant], className);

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
