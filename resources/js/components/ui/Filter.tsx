import { cn } from '@/lib/cn';
import { Icon } from './Icon';

interface Props {
    variant?: 'outline' | 'plain';
    label: string;
    options: Map<string, string>;
    value?: string;
    onChange: (value: string) => void;
}

export function Filter({ variant, label, options, value, onChange }: Props) {
    return (
        <label
            className={cn(
                'relative flex max-w-full items-center gap-1.5 rounded-button px-2 text-[15px] font-medium hover:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-blue max-md:text-[14px] max-[365px]:gap-1 max-[365px]:px-1.5 md:has-focus-visible:outline-offset-2',
                variant === 'outline'
                    ? 'min-h-11 min-w-0 justify-between border border-rule @min-[720px]:px-3'
                    : 'min-h-[34px] touch-target:min-h-11',
                value ? 'bg-tint text-blue' : 'text-sub',
            )}
        >
            <span className="truncate" aria-hidden>
                {value ? (options.get(value) ?? value) : label}
            </span>
            <Icon name="expand" className="size-4 shrink-0" />
            <select
                aria-label={label}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                value={value ?? ''}
                onChange={(event) => onChange(event.target.value)}
            >
                <option value="">{label}</option>
                {value && !options.has(value) && <option value={value}>{value}</option>}
                {[...options].map(([id, name]) => (
                    <option key={id} value={id}>
                        {name}
                    </option>
                ))}
            </select>
        </label>
    );
}
