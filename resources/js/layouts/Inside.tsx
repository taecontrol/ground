import { Link, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BrandLink } from '@/components/brand/Brand';
import { AccountMenu } from '@/components/AccountMenu';
import { NoteSearch } from '@/components/search/NoteSearch';
import { SpacesNav, navRow } from '@/components/spaces/SpacesNav';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { useHistoryOf } from '@/lib/history';
import { takeArrival } from '@/lib/motion';
import { useOfflineScreen } from '@/lib/offline';
import { useSystemBars } from '@/lib/systemBars';
import type { SharedProps } from '@/types';

interface Props {
    admin: boolean;
    startsAtTop?: boolean;
    fills?: boolean;
    children: ReactNode;
}

export function Inside({ admin, startsAtTop = false, fills = false, children }: Props) {
    const page = usePage<SharedProps>();
    const { community, person, spaces } = page.props;
    const { copy } = useLocale();
    const [arriving] = useState(takeArrival);
    const [browsing, setBrowsing] = useState(false);
    useHistoryOf(`${person?.id}:${admin ? 'admin' : 'person'}:${(spaces ?? []).map((space) => space.id).join()}`);
    useSystemBars();
    useOfflineScreen();
    const main = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!arriving) return;
        const heading = main.current?.querySelector('h1');
        if (heading) {
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
        }
    }, [arriving]);

    const onHome = page.component === 'Home';
    const onWork = page.component === 'Work';
    const onPeople = page.url.startsWith('/people');

    return (
        <div
            data-arriving={arriving ? '' : undefined}
            className={cn(
                'group/inside grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]',
                'pt-[max(10px,env(safe-area-inset-top))] pr-[max(10px,env(safe-area-inset-right))] pb-[max(10px,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)]',
                'max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)] max-md:pt-[env(safe-area-inset-top)] max-md:pr-[env(safe-area-inset-right)] max-md:pb-0',
            )}
        >
            <aside
                className={cn(
                    'z-1 flex flex-col gap-[22px] px-3.5 pt-4 pb-1.5',
                    "before:order-1 before:-mx-3.5 before:flex-1 before:content-[''] before:bg-dots",
                    'before:[mask-image:linear-gradient(152deg,transparent_19%,#0009_74%,transparent_99%)]',
                    'max-md:flex-row max-md:items-center max-md:gap-2 max-md:px-4 max-md:py-2 max-md:before:hidden',
                    'max-xs:gap-1 max-xs:px-2.5',
                    arriving && 'motion-safe:animate-[slide-rail_430ms_20ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                    arriving && 'max-md:motion-safe:[animation-name:slide-bar]',
                )}
            >
                <BrandLink className="max-md:min-h-11 max-md:flex-none" />
                <div
                    className={cn(
                        'flex min-w-0 items-start gap-2.5 border-t border-rule px-2.5 pt-[19px]',
                        'text-left text-[15px] leading-[1.4] font-semibold wrap-anywhere',
                        'max-md:flex-1 max-md:border-t-0 max-md:border-l max-md:border-l-edge max-md:p-0 max-md:pl-3 max-md:text-[14px] max-xs:pl-2',
                    )}
                >
                    <Icon name="community" className="mt-px text-sub max-md:hidden" />
                    <span className="min-w-0 max-md:truncate" title={community ?? undefined}>
                        {community}
                    </span>
                </div>
                {person && <NoteSearch key={person.id} />}
                <Link
                    href="/"
                    prefetch
                    className={cn(
                        navRow,
                        '-mt-3 min-h-[42px] font-semibold max-md:hidden',
                        onHome && 'bg-selected text-blue hover:bg-selected',
                    )}
                    aria-current={onHome ? 'page' : undefined}
                >
                    <Icon name="inbox" className={cn(!onHome && 'text-sub')} />
                    {copy.inbox}
                </Link>
                <Link
                    href="/work"
                    prefetch
                    className={cn(
                        navRow,
                        '-mt-3 min-h-[42px] font-semibold max-md:hidden',
                        onWork && 'bg-selected text-blue hover:bg-selected',
                    )}
                    aria-current={onWork ? 'page' : undefined}
                >
                    <Icon name="board" className={cn(!onWork && 'text-sub')} />
                    {copy.work}
                </Link>
                <Link
                    href="/people"
                    prefetch
                    className={cn(
                        'flex min-h-[42px] items-center gap-2.5 rounded-button px-2.5 text-[15px] leading-[1.35] font-semibold',
                        '-mt-3 max-md:hidden',
                        onPeople ? 'bg-selected text-blue' : 'hover:bg-tint',
                    )}
                    aria-current={onPeople ? 'page' : undefined}
                >
                    <Icon name="people" className={cn(!onPeople && 'text-sub')} />
                    {copy.members}
                </Link>
                <div className="-mt-3 flex min-h-0 flex-col border-t border-rule pt-2 max-md:hidden">
                    <SpacesNav />
                </div>
                <IconButton
                    icon="sidebar"
                    label={copy.spaces}
                    className="size-11 flex-none text-ink md:hidden"
                    iconClassName="size-[21px]"
                    aria-haspopup="dialog"
                    onClick={() => setBrowsing(true)}
                />
                {person && <AccountMenu name={person.name} isAdmin={admin} />}
            </aside>
            <main
                ref={main}
                tabIndex={-1}
                className={cn(
                    'isolate rounded-pane border border-rule bg-surface shadow-[0_1px_3px_#182b4710] outline-none',
                    'max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0',
                    fills
                        ? 'flex min-h-0 flex-col overflow-hidden max-md:overflow-y-auto max-md:pb-[env(safe-area-inset-bottom)]'
                        : cn(
                              'flex flex-col items-center overflow-auto p-8',
                              "before:content-[''] after:flex-[1.4] after:content-['']",
                              startsAtTop
                                  ? 'before:h-[clamp(0px,calc(14vh-42px),104px)] before:flex-none max-md:before:h-2.5'
                                  : 'before:flex-1',
                              'max-md:px-5 max-md:pt-[22px] max-md:pb-[calc(22px+env(safe-area-inset-bottom))] max-xs:px-4',
                          ),
                    arriving && 'motion-safe:animate-[unfold_540ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                )}
            >
                {children}
            </main>
            {browsing && (
                <Dialog title={community ?? ''} align="start" onClose={() => setBrowsing(false)}>
                    <div className="-mx-2.5 mt-3 flex min-h-0 flex-col">
                        <Link
                            href="/"
                            prefetch
                            className={cn(navRow, onHome && 'bg-selected text-blue hover:bg-selected')}
                            aria-current={onHome ? 'page' : undefined}
                            onClick={() => setBrowsing(false)}
                        >
                            <Icon name="inbox" className={cn(!onHome && 'text-sub')} />
                            {copy.inbox}
                        </Link>
                        <Link
                            href="/work"
                            prefetch
                            className={cn(navRow, onWork && 'bg-selected text-blue hover:bg-selected')}
                            aria-current={onWork ? 'page' : undefined}
                            onClick={() => setBrowsing(false)}
                        >
                            <Icon name="board" className={cn(!onWork && 'text-sub')} />
                            {copy.work}
                        </Link>
                        <Link
                            href="/people"
                            prefetch
                            className={cn(navRow, onPeople && 'bg-selected text-blue hover:bg-selected')}
                            aria-current={onPeople ? 'page' : undefined}
                            onClick={() => setBrowsing(false)}
                        >
                            <Icon name="people" className={cn(!onPeople && 'text-sub')} />
                            {copy.members}
                        </Link>
                        <div className="mt-2 flex min-h-0 flex-col border-t border-rule pt-2">
                            <SpacesNav onLeave={() => setBrowsing(false)} />
                        </div>
                    </div>
                </Dialog>
            )}
        </div>
    );
}
