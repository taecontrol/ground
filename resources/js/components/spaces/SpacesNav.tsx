import { Link, usePage } from '@inertiajs/react';
import { RailLink, railRow } from '@/components/RailLink';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { SharedProps } from '@/types';
import { Access } from './Access';

export function SpacesNav({ place }: { place: number }) {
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
                />
            </div>
            {spaces.length > 0 && (
                <nav className="flex min-h-0 flex-col overflow-y-auto" aria-labelledby="my-spaces">
                    {spaces.map((space, index) => {
                        const current = path === `/spaces/${space.id}` || path.startsWith(`/spaces/${space.id}/`);
                        const twin = spaces.some((other) => other !== space && other.name === space.name);

                        return (
                            <RailLink
                                key={space.id}
                                href={`/spaces/${space.id}`}
                                current={current}
                                place={place + index}
                                className={cn('items-start', current && 'font-semibold')}
                                icon={
                                    <span className={cn('mt-[2px] inline-flex', !current && 'text-sub')}>
                                        <Access compact visibility={space.visibility} />
                                    </span>
                                }
                            >
                                <span className="min-w-0">
                                    {space.name}
                                    {twin && space.purpose && (
                                        <span className="mt-1 block text-[13px] leading-[1.3] font-normal text-sub">
                                            {space.purpose}
                                        </span>
                                    )}
                                </span>
                            </RailLink>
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
                className={cn(railRow, 'mt-1 text-blue', browsing && 'bg-selected hover:bg-selected')}
                aria-current={browsing ? 'page' : undefined}
            >
                <Icon name="find" />
                {copy.browseSpaces}
            </Link>
        </>
    );
}
