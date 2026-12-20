import { useId } from 'react';
import { cn } from '@/lib/cn';
import { segmentSize } from './Button';

interface Props<T extends string> {
    label: string;
    options: Record<T, string>;
    value: T;
    disabled: boolean;
    onChange: (value: T) => void;
}

export function SegmentedChoice<T extends string>({ label, options, value, disabled, onChange }: Props<T>) {
    const name = useId();
    return (
        <fieldset disabled={disabled} className="inline-flex rounded-button bg-tint p-0.5">
            <legend className="sr-only">{label}</legend>
            {(Object.keys(options) as T[]).map((level) => (
                <label key={level} className="relative cursor-pointer">
                    <input
                        type="radio"
                        name={name}
                        value={level}
                        checked={value === level}
                        onChange={() => onChange(level)}
                        className="peer sr-only min-h-0 min-w-0"
                    />
                    <span
                        className={cn(
                            segmentSize,
                            'grid min-w-[48px] place-items-center rounded-small px-2 text-[14px] font-medium whitespace-nowrap text-sub peer-checked:bg-white peer-checked:font-semibold peer-checked:text-deep peer-checked:inset-ring-1 peer-checked:inset-ring-blue peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-focus hover:text-blue forced-colors:peer-checked:underline',
                        )}
                    >
                        {options[level]}
                    </span>
                </label>
            ))}
        </fieldset>
    );
}
