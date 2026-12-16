import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';

type Props = ({ name: string; icon?: undefined } | { icon: IconName; name?: undefined }) & {
    className?: string;
    iconClassName?: string;
};

export function Avatar({ name, icon, className, iconClassName }: Props) {
    return (
        <span
            className={cn(
                'grid size-[42px] flex-none place-items-center rounded-full bg-sky text-[15px] font-[570] text-[#244dbe]',
                'max-md:size-9 max-md:text-[13px]',
                className,
            )}
            aria-hidden={icon ? undefined : 'true'}
        >
            {icon ? (
                <Icon name={icon} className={iconClassName} />
            ) : (
                name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0])
                    .join('')
            )}
        </span>
    );
}
