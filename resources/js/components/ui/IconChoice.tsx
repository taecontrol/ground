import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar';
import { cn } from '@/lib/cn';
import { pressable } from './Button';
import { Icon, type IconName } from './Icon';

interface Props<T extends string> {
    label: string;
    options: { value: T; label: string; icon: IconName }[];
    value: T;
    pending: T | null;
    onChange: (value: T) => void;
}

export function IconChoice<T extends string>({ label, options, value, pending, onChange }: Props<T>) {
    return (
        <Toolbar aria-label={label} disabled={pending !== null} className="flex gap-[3px] p-[3px]">
            {options.map((option) => (
                <ToolbarButton
                    key={option.value}
                    aria-label={option.label}
                    title={option.label}
                    aria-pressed={(pending ?? value) === option.value}
                    aria-busy={pending === option.value}
                    onClick={() => {
                        if (option.value !== value) onChange(option.value);
                    }}
                    className={cn(
                        pressable,
                        'h-[34px] w-[40px] rounded-small text-sub focus-visible:outline-2 focus-visible:outline-offset-1 touch-target:size-[44px]',
                        'not-aria-disabled:not-aria-pressed:hover:bg-tint not-aria-disabled:not-aria-pressed:hover:text-blue aria-disabled:cursor-wait',
                        'aria-pressed:not-aria-busy:bg-action aria-pressed:not-aria-busy:text-white forced-colors:aria-pressed:outline-2 aria-pressed:[&_svg]:stroke-[2.4]',
                        'aria-busy:bg-sky aria-busy:text-deep aria-busy:inset-ring-1 aria-busy:inset-ring-blue',
                    )}
                >
                    <Icon name={option.icon} />
                </ToolbarButton>
            ))}
        </Toolbar>
    );
}
