import { Link } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { pressable } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { useRunsAsApp } from '@/lib/install';
import { keyHint } from '@/lib/shortcuts';

export const railRow = cn(
    pressable,
    'min-h-10 w-full flex-none justify-start gap-2.5 px-2.5 py-2 text-left text-[15px] font-medium wrap-anywhere',
    'hover:bg-tint focus-visible:-outline-offset-2 max-md:min-h-11',
);

const swaps = 'motion-safe:transition-opacity group-data-held/inside:delay-300';

interface Props {
    href: string;
    prefetch?: boolean;
    current: boolean;
    place: number;
    icon: ReactNode;
    className?: string;
    children: ReactNode;
}

export function RailLink({ href, prefetch, current, place, icon, className, children }: Props) {
    const hint = useRunsAsApp() && place < 10 ? keyHint(String(place)) : null;

    return (
        <Link
            href={href}
            prefetch={prefetch}
            className={cn(railRow, current && 'bg-selected text-blue hover:bg-selected', className)}
            aria-current={current ? 'page' : undefined}
            aria-keyshortcuts={hint?.spoken}
            title={hint?.shown}
        >
            <span className="relative inline-flex">
                <span className={cn('inline-flex', hint && [swaps, 'group-data-held/inside:opacity-0'])}>{icon}</span>
                {hint && (
                    <kbd
                        aria-hidden="true"
                        className={cn(
                            'absolute inset-0 grid place-items-center font-mono text-[15px] font-semibold text-ink opacity-0',
                            swaps,
                            'group-data-held/inside:opacity-100',
                        )}
                    >
                        {place}
                    </kbd>
                )}
            </span>
            {children}
        </Link>
    );
}
