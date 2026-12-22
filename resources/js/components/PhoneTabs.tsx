import { Link } from '@inertiajs/react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { leaveDetail } from '@/lib/detail';
import { returnToTop } from '@/lib/keptPlace';

export type Place = 'inbox' | 'work' | 'spaces' | 'members';

const places: { place: Place; href: string; icon: IconName }[] = [
    { place: 'inbox', href: '/', icon: 'inbox' },
    { place: 'work', href: '/work', icon: 'board' },
    { place: 'spaces', href: '/spaces/mine', icon: 'layers' },
    { place: 'members', href: '/people', icon: 'people' },
];

export function PhoneTabs({ at, className }: { at: Place | null; className?: string }) {
    const { copy } = useLocale();

    return (
        <nav
            aria-label={copy.places}
            className={cn(
                'grid grid-cols-4 border-t border-rule bg-canvas px-2 pb-[env(safe-area-inset-bottom)] select-none md:hidden',
                className,
            )}
        >
            {places.map(({ place, href, icon }) => (
                <Link
                    key={place}
                    href={href}
                    prefetch
                    onClick={(event) => {
                        if (window.location.pathname === href && (leaveDetail() || returnToTop()))
                            event.preventDefault();
                    }}
                    aria-current={at === place ? 'page' : undefined}
                    className={cn(
                        'flex min-h-[46px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-button text-[12px] leading-[1.2] font-medium text-sub focus-visible:-outline-offset-2',
                        'active:text-blue aria-[current]:font-semibold aria-[current]:text-blue',
                    )}
                >
                    <Icon name={icon} className="size-5" />
                    <span className="max-w-full truncate px-0.5">{copy[place]}</span>
                </Link>
            ))}
        </nav>
    );
}
