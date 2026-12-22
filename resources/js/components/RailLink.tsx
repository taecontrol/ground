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

interface Props {
    href: string;
    current: boolean;
    place: number;
    className?: string;
    children: ReactNode;
}

export function RailLink({ href, current, place, className, children }: Props) {
    const hint = useRunsAsApp() && place < 10 ? keyHint(String(place)) : null;

    return (
        <Link
            href={href}
            prefetch
            className={cn(
                railRow,
                'group/row relative',
                current && 'bg-selected text-blue hover:bg-selected',
                className,
            )}
            aria-current={current ? 'page' : undefined}
            aria-keyshortcuts={hint?.spoken}
        >
            {children}
            {hint && (
                <kbd
                    aria-hidden="true"
                    className={cn(
                        'pointer-events-none absolute right-1.5 rounded-small border border-edge bg-raised px-1.5 py-0.5 font-mono text-[12px] leading-[1.35] font-medium text-sub',
                        'opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100',
                        'group-data-held/inside:opacity-100 group-data-held/inside:delay-300',
                    )}
                >
                    {hint.shown}
                </kbd>
            )}
        </Link>
    );
}
