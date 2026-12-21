import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';

const graphemes = new Intl.Segmenter();

function initials(name: string) {
    return name
        .split(/\s+/, 2)
        .map((part) => graphemes.segment(part).containing(0)?.segment)
        .join('');
}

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
            {icon ? <Icon name={icon} className={iconClassName} /> : initials(name)}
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
        'bg-selected text-deep',
        'bg-blush text-red',
        'bg-sky text-deep',
    ];
    const sizeClass = {
        30: 'size-[30px] rounded-[9px] text-[11px]',
        38: 'size-[38px] rounded-[11px] text-[14px]',
        52: 'size-[52px] rounded-[15px] text-[19px]',
    }[size];
    return (
        <span
            aria-hidden
            className={cn(
                sizeClass,
                'inline-grid shrink-0 place-items-center font-semibold',
                m.agent
                    ? 'relative bg-sky text-deep group-data-[expanded]:bg-surface'
                    : ['rounded-full', colors[m.id % colors.length]],
            )}
        >
            {initials(m.name)}
            {m.agent && (
                <svg
                    viewBox="0 0 20 20"
                    className="absolute -right-[8%] -bottom-[8%] size-[42%] rounded-full bg-field text-white ring-[1.5px] ring-white"
                >
                    <path fill="currentColor" d="m3 8 7-4 7 4-7 4Z" />
                    <path stroke="currentColor" fill="none" strokeWidth="1.7" d="m3 11 7 4 7-4" />
                </svg>
            )}
        </span>
    );
}
