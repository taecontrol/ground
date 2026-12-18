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
                'grid size-[42px] flex-none place-items-center rounded-full bg-sky text-[15px] font-semibold text-blue',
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

export function MemberAvatar({
    member: m,
    size = 38,
}: {
    member: { id: number; name: string; agent: boolean };
    size?: 30 | 38 | 52;
}) {
    const colors = [
        'bg-mint text-night',
        'bg-sky text-deep',
        'bg-amber text-night',
        'bg-selected text-night',
        'bg-blush text-red',
        'bg-sky text-deep',
    ];
    const id = m.id;
    const sizeClass = {
        30: 'size-[30px] rounded-[9px] text-[11px]',
        38: 'size-[38px] rounded-[11px] text-[14px]',
        52: 'size-[52px] rounded-[15px] text-[19px]',
    }[size];
    if (!m.agent)
        return (
            <span
                aria-hidden
                className={cn(
                    sizeClass,
                    'inline-grid shrink-0 place-items-center rounded-full font-semibold',
                    colors[id % 6],
                )}
            >
                {m.name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join('')}
            </span>
        );
    return (
        <svg aria-hidden viewBox="0 0 40 40" className={cn(sizeClass, 'shrink-0')} fill="none">
            <rect width="40" height="40" className={['fill-deep', 'fill-blue', 'fill-ink'][id % 3]} />
            <g transform={['rotate(-30 20 20)', 'rotate(0 20 20)', 'rotate(28 20 20)'][id % 3]}>
                {[0, 1, 2].map((i) => (
                    <path
                        key={i}
                        className={['fill-sky', 'fill-mint', 'fill-amber'][id % 3]}
                        fillOpacity={[0.52, 0.78, 1][i]}
                        transform={'translate(0 ' + i * -5 + ')'}
                        d="M7 25 20 18 33 25 20 32Z"
                    />
                ))}
            </g>
        </svg>
    );
}
