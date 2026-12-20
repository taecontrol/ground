import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { segmentSize } from './Button';

interface Props<T extends string> {
    label: string;
    options: Record<T, string>;
    icon?: (value: T) => ReactNode;
    onSubmit?: () => void;
    value: T;
    disabled: boolean;
    onChange: (value: T) => void;
}

export function SegmentedChoice<T extends string>({
    label,
    options,
    icon,
    value,
    disabled,
    onChange,
    onSubmit,
}: Props<T>) {
    const name = useId();
    return (
        <fieldset
            disabled={disabled}
            className={icon ? 'grid grid-cols-3 gap-1.5' : 'inline-flex rounded-button bg-tint p-0.5'}
        >
            <legend className={icon ? 'mb-2 font-semibold' : 'sr-only'}>{label}</legend>
            {(Object.keys(options) as T[]).map((level) => (
                <label key={level} className="relative flex cursor-pointer">
                    <input
                        type="radio"
                        name={name}
                        value={level}
                        checked={value === level}
                        onChange={() => onChange(level)}
                        onKeyDown={(event) => {
                            if (onSubmit && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                onSubmit();
                            }
                        }}
                        className={
                            icon
                                ? 'peer absolute inset-0 z-1 size-full cursor-pointer opacity-0'
                                : 'peer sr-only min-h-0 min-w-0'
                        }
                    />
                    <span
                        className={cn(
                            'text-[14px] font-medium text-sub peer-checked:font-semibold peer-checked:text-deep peer-checked:inset-ring-blue peer-focus-visible:outline-focus forced-colors:peer-checked:underline',
                            icon
                                ? 'flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-button px-1 py-2 text-center leading-tight inset-ring-1 inset-ring-rule peer-checked:bg-sky peer-checked:inset-ring-2 peer-hover:bg-tint peer-checked:peer-hover:bg-sky peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2'
                                : [
                                      segmentSize,
                                      'grid min-w-[48px] place-items-center rounded-small px-2 whitespace-nowrap peer-checked:bg-white peer-checked:inset-ring-1 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 hover:text-blue',
                                  ],
                        )}
                    >
                        {icon?.(level)}
                        {options[level]}
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
