import { Link } from '@inertiajs/react';
import { Button as Pressable, type ButtonProps } from '@ui-sdk/react/button';
import { cn } from '@/lib/cn';
import { pressable } from './Button';
import { Icon, type IconName } from './Icon';

const variants = {
    ghost: 'text-sub hover:bg-tint',
    accent: 'text-sub hover:bg-tint hover:text-blue',
    danger: 'text-sub hover:bg-blush hover:text-red',
    outline: 'border border-edge hover:bg-hover',
};

interface Props extends Omit<ButtonProps, 'className' | 'children' | 'render' | 'aria-label' | 'title'> {
    icon: IconName;
    label: string;
    hint?: boolean;
    variant?: keyof typeof variants;
    href?: string;
    over?: boolean;
    onVisit?: () => void;
    className?: string;
    iconClassName?: string;
}

export function IconButton({
    icon,
    label,
    hint = false,
    variant = 'ghost',
    href,
    over,
    onVisit,
    className,
    iconClassName,
    ...props
}: Props) {
    const classes = cn(pressable, 'size-9 flex-none rounded-small aria-busy:opacity-75', variants[variant], className);
    const drawing = <Icon name={icon} className={iconClassName} />;

    if (href !== undefined) {
        return (
            <Link
                href={href}
                as="button"
                prefetch
                preserveState={over}
                preserveScroll={over}
                className={classes}
                aria-label={label}
                title={hint ? label : undefined}
                onClick={onVisit}
            >
                {drawing}
            </Link>
        );
    }

    return (
        <Pressable className={classes} aria-label={label} title={hint ? label : undefined} {...props}>
            {drawing}
        </Pressable>
    );
}
