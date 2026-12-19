import { Button as Pressable } from '@ui-sdk/react/button';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

const raised = cn(
    'min-h-[58px] w-full rounded-button bg-white px-[22px] py-3 text-[18px] font-bold tracking-[-0.012em] text-field',
    'shadow-[0_5px_0_var(--color-shade),0_9px_17px_#0a288f38]',
    'relative hover:before:absolute hover:before:inset-x-0 hover:before:-inset-y-[3px]',
    'motion-safe:transition-[translate,box-shadow] motion-safe:duration-150',
    'not-aria-busy:hover:-translate-y-[3px] not-aria-busy:hover:shadow-[0_8px_0_var(--color-shade),0_11px_18px_#0c29944d]',
    'not-aria-busy:active:translate-y-[3px] not-aria-busy:active:shadow-[0_2px_0_var(--color-shade)]',
    'aria-busy:cursor-wait aria-busy:bg-night aria-busy:text-white aria-busy:shadow-none',
    'max-md:min-h-14 max-md:px-[18px] max-md:text-[17px]',
);

const sizes = {
    md: 'mt-[26px] gap-3',
    xl: cn(
        'min-h-[72px] w-[min(100%,306px)] gap-[18px] text-[23px]',
        'max-md:min-h-16 max-md:w-[min(100%,270px)] max-md:text-[21px]',
    ),
};

interface Props {
    label: string;
    icon: IconName;
    trailing?: boolean;
    size?: keyof typeof sizes;
    describedBy?: string;
    pendingLabel?: string;
    disabled?: boolean;
    className?: string;
    onPress: () => Promise<unknown> | void;
}

export function RaisedButton({
    label,
    icon,
    trailing = false,
    size = 'md',
    describedBy,
    pendingLabel,
    disabled,
    className,
    onPress,
}: Props) {
    const { copy } = useLocale();
    const pending = pendingLabel ?? copy.confirming;

    return (
        <Pressable
            disabled={disabled}
            className={cn(pressable, raised, 'group', sizes[size], className)}
            aria-describedby={describedBy}
            pendingAnnouncement={pending}
            onClick={() => onPress()}
        >
            {(state) =>
                state.pending ? (
                    <>
                        <Icon name="spin" className="size-[23px] motion-safe:animate-[spin_0.8s_linear_infinite]" />
                        {pending}
                    </>
                ) : trailing ? (
                    <>
                        {label}
                        <Icon
                            name={icon}
                            className={cn(
                                'rotate-180 group-hover:translate-x-[5px]',
                                'motion-safe:transition-[translate] motion-safe:duration-150',
                                size === 'xl' ? 'size-[26px]' : 'size-[23px]',
                            )}
                        />
                    </>
                ) : (
                    <>
                        <Icon name={icon} className="size-[23px]" />
                        {label}
                    </>
                )
            }
        </Pressable>
    );
}

export function RaisedLink({ href, label, className }: { href: string; label: string; className?: string }) {
    return (
        <a href={href} className={cn('flex items-center justify-center', raised, className)}>
            {label}
        </a>
    );
}
