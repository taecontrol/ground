import { Link } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';

interface Props {
    href: string;
    icon?: IconName;
    className?: string;
    children: ReactNode;
}

export function OutsideLink({ href, icon, className, children }: Props) {
    return (
        <Link
            href={href}
            className={cn(
                pressable,
                'mx-auto mt-5 flex min-h-11 w-fit gap-2 rounded-small px-3.5 text-[16px] text-sky hover:bg-field hover:text-white',
                className,
            )}
        >
            {icon && <Icon name={icon} />}
            {children}
        </Link>
    );
}
