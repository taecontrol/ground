import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export function DateInput({ className, ...props }: ComponentProps<'input'>) {
    return (
        <input
            type="date"
            min="0001-01-01"
            max="9999-12-31"
            className={cn(
                'peer absolute inset-0 size-full cursor-pointer opacity-0 focus-visible:opacity-100 focus-visible:outline-none',
                '[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0',
                className,
            )}
            {...props}
        />
    );
}
