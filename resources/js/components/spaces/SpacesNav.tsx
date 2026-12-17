import { Link, usePage } from '@inertiajs/react';
import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { SharedProps } from '@/types';
import { Access } from './Access';

export const navRow = cn(
    pressable,
    'min-h-10 w-full flex-none justify-start gap-2.5 px-2.5 py-2 text-left text-[15px] font-medium wrap-anywhere',
    'hover:bg-tint focus-visible:-outline-offset-2 max-md:min-h-11',
);

export function SpacesNav({ onLeave }: { onLeave?: () => void }) {
    const page = usePage<SharedProps>();
    const { copy } = useLocale();
    const spaces = page.props.spaces ?? [];
    const path = page.url.split(/[?#]/)[0];
    const browsing = path === '/spaces';

    return (
        <>
            <div className="flex flex-none items-center justify-between pl-2.5 text-[14px] font-semibold text-sub">
                <span id="my-spaces">{copy.mySpaces}</span>
                <IconButton
                    icon="add"
                    hint
                    variant="accent"
                    className="size-10 max-md:size-11"
                    label={copy.createSpace}
                    href="/spaces/new"
                    over
                    onVisit={onLeave}
                />
            </div>
            {spaces.length > 0 && (
                <nav className="flex min-h-0 flex-col overflow-y-auto" aria-labelledby="my-spaces">
                    {spaces.map((space) => {
                        const current = path === `/spaces/${space.id}` || path.startsWith(`/spaces/${space.id}/`);
                        const twin = spaces.some((other) => other !== space && other.name === space.name);

                        return (
                            <Link
                                key={space.id}
                                href={`/spaces/${space.id}`}
                                prefetch
                                className={cn(
                                    navRow,
                                    'items-start',
                                    current ? 'bg-selected font-semibold text-blue hover:bg-selected' : '',
                                )}
                                aria-current={current ? 'page' : undefined}
                                onClick={onLeave}
                            >
                                <span className={cn('mt-[2px] inline-flex', !current && 'text-sub')}>
                                    <Access compact visibility={space.visibility} />
                                </span>
                                <span className="min-w-0">
                                    {space.name}
                                    {twin && space.purpose && (
                                        <span className="mt-1 block text-[13px] leading-[1.3] font-normal text-sub">
                                            {space.purpose}
                                        </span>
                                    )}
                                </span>
                            </Link>
                        );
                    })}
                </nav>
            )}
            <Link
                href="/spaces"
                as="button"
                prefetch
                preserveState
                preserveScroll
                className={cn(navRow, 'mt-1 text-blue', browsing && 'bg-selected hover:bg-selected')}
                aria-current={browsing ? 'page' : undefined}
                onClick={onLeave}
            >
                <Icon name="find" />
                {copy.browseSpaces}
            </Link>
        </>
    );
}
