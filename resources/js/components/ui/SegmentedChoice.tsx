import { useId } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';
import { segmentSize } from './Button';

interface Props<T extends string> {
    label: string;
    options: Record<T, string>;
    value: T;
    disabled?: boolean;
    icons?: Record<T, IconName>;
    onChange: (value: T) => void;
}

export function SegmentedChoice<T extends string>({ label, options, value, disabled, icons, onChange }: Props<T>) {
    const name = useId();
    return (
        <fieldset
            disabled={disabled}
            className={cn('inline-flex rounded-button', icons ? 'bg-canvas p-[3px]' : 'bg-tint p-0.5')}
        >
            <legend className="sr-only">{label}</legend>
            {(Object.keys(options) as T[]).map((level) => (
                <label key={level} className="relative cursor-pointer" title={icons && options[level]}>
                    <input
                        type="radio"
                        name={name}
                        aria-label={icons && options[level]}
                        value={level}
                        checked={value === level}
                        onChange={() => onChange(level)}
                        className="peer sr-only min-h-0 min-w-0"
                    />
                    <span
                        className={cn(
                            segmentSize,
                            'grid place-items-center rounded-small text-[14px] font-medium whitespace-nowrap text-sub peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-focus hover:text-blue forced-colors:peer-checked:underline',
                            icons
                                ? 'w-11 peer-checked:bg-raised peer-checked:text-blue peer-checked:shadow-sm hover:bg-tint forced-colors:peer-checked:outline-2 touch-target:min-h-[38px] peer-checked:[&_svg]:stroke-[2.4]'
                                : 'min-w-[48px] px-2 peer-checked:bg-surface peer-checked:font-semibold peer-checked:text-deep peer-checked:inset-ring-1 peer-checked:inset-ring-blue',
                        )}
                    >
                        {icons ? <Icon name={icons[level]} /> : options[level]}
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
