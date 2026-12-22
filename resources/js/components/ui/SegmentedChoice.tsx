import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { segmentSize } from './Button';

interface Props<T extends string> {
    label: string;
    options: Record<T, string>;
    icon?: (value: T) => ReactNode;
    iconOnly?: boolean;
    onSubmit?: () => void;
    value: T;
    disabled?: boolean;
    onChange: (value: T) => void;
}

export function SegmentedChoice<T extends string>({
    label,
    options,
    icon,
    iconOnly = false,
    value,
    disabled,
    onChange,
    onSubmit,
}: Props<T>) {
    const name = useId();
    const stacked = icon && !iconOnly;
    return (
        <fieldset
            disabled={disabled}
            className={
                stacked
                    ? 'grid grid-cols-3 gap-1.5'
                    : cn('inline-flex rounded-button', iconOnly ? 'bg-canvas p-[3px]' : 'bg-tint p-0.5')
            }
        >
            <legend className={stacked ? 'mb-2 font-semibold' : 'sr-only'}>{label}</legend>
            {(Object.keys(options) as T[]).map((level) => (
                <label
                    key={level}
                    className="relative flex cursor-pointer"
                    title={iconOnly ? options[level] : undefined}
                >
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
                            stacked
                                ? 'peer absolute inset-0 z-1 size-full cursor-pointer opacity-0'
                                : 'peer sr-only min-h-0 min-w-0'
                        }
                    />
                    <span
                        className={cn(
                            'text-[14px] font-medium text-sub peer-checked:font-semibold peer-checked:text-deep peer-checked:inset-ring-blue peer-focus-visible:outline-focus forced-colors:peer-checked:underline',
                            stacked
                                ? 'flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-button px-1 py-2 text-center leading-tight inset-ring-1 inset-ring-rule peer-checked:bg-sky peer-checked:inset-ring-2 peer-hover:bg-tint peer-checked:peer-hover:bg-sky peer-focus-visible:outline-2 md:peer-focus-visible:outline-3 md:peer-focus-visible:outline-offset-2'
                                : [
                                      segmentSize,
                                      'grid place-items-center rounded-small whitespace-nowrap peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 hover:text-blue',
                                      iconOnly
                                          ? 'w-11 peer-checked:bg-raised peer-checked:text-blue peer-checked:shadow-sm hover:bg-tint forced-colors:peer-checked:outline-2 touch-target:min-h-[38px] peer-checked:[&_svg]:stroke-[2.4]'
                                          : 'min-w-[48px] px-2 peer-checked:bg-surface peer-checked:inset-ring-1',
                                  ],
                        )}
                    >
                        {icon?.(level)}
                        {iconOnly ? <span className="sr-only">{options[level]}</span> : options[level]}
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
