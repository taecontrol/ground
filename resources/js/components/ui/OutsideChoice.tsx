import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function OutsideChoice({
    name,
    checked,
    select,
    compact,
    children,
}: {
    name: string;
    checked: boolean;
    select: () => void;
    compact?: boolean;
    children: ReactNode;
}) {
    return (
        <label
            className={cn(
                'flex min-h-14 cursor-pointer items-center gap-3 rounded-field border-2 border-transparent bg-field px-4 py-3 text-left text-[18px] font-semibold hover:bg-night has-checked:border-white has-checked:bg-night has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus max-md:px-3 max-md:text-[17px]',
                compact && 'min-h-[52px] justify-center gap-2 px-2 text-[16px] max-md:px-2 max-md:text-[15px]',
            )}
        >
            <input
                type="radio"
                className="size-5 min-h-0 min-w-0 shrink-0 appearance-none rounded-full border-2 border-sky outline-none checked:border-white checked:bg-white checked:shadow-[inset_0_0_0_4px_var(--color-night)] forced-colors:appearance-auto"
                name={name}
                checked={checked}
                onChange={select}
            />
            {children}
        </label>
    );
}
