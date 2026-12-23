import { router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BrandLink } from '@/components/brand/Brand';
import { AccountMenu } from '@/components/AccountMenu';
import { PhoneTabs } from '@/components/PhoneTabs';
import { RailLink } from '@/components/RailLink';
import { TitleBar } from '@/components/TitleBar';
import { UnsavedText } from '@/components/UnsavedText';
import { NoteSearch } from '@/components/search/NoteSearch';
import { SpacesNav } from '@/components/spaces/SpacesNav';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { useHistoryOf } from '@/lib/history';
import { useLostVisit } from '@/lib/lostVisit';
import { takeArrival } from '@/lib/motion';
import { useNotifications } from '@/lib/notifications';
import { useOfflineScreen } from '@/lib/offline';
import { useAppShortcut, useModifierHeld } from '@/lib/shortcuts';
import { useSystemBars } from '@/lib/systemBars';
import { useTravel } from '@/lib/travel';
import { keepUnsavedOf } from '@/lib/unsaved';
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
    const lost = useLostVisit();
    useHistoryOf(`${person?.id}:${admin ? 'admin' : 'person'}:${(spaces ?? []).map((space) => space.id).join()}`);
    useSystemBars();
    useOfflineScreen();
    useNotifications();
    const main = useRef<HTMLElement>(null);
    const reader = person?.id;

    useEffect(() => {
        if (reader) void keepUnsavedOf(reader);
    }, [reader]);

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
    const reading = Boolean(page.props.note ?? page.props.creating ?? page.props.opening);
    const inSpace = page.component === 'Space' || page.component === 'Account' || page.component === 'About';
    useTravel(main, reading ? 2 : inSpace ? 1 : 0);

    const rail: { href: string; icon: IconName; label: string; current: boolean }[] = [
        { href: '/', icon: 'inbox', label: copy.inbox, current: onHome },
        { href: '/work', icon: 'board', label: copy.work, current: onWork },
        { href: '/people', icon: 'people', label: copy.members, current: onPeople },
    ];
    const held = useModifierHeld();
    useAppShortcut(({ key, code }) => {
        const place = /^[1-9]$/.exec(key)?.[0] ?? /^Digit([1-9])$/.exec(code)?.[1];
        const href =
            place &&
            [...rail.map((row) => row.href), ...(spaces ?? []).map((space) => `/spaces/${space.id}`)][+place - 1];
        return href ? () => router.visit(href) : undefined;
    });

    return (
        <div
            data-held={held ? '' : undefined}
            data-arriving={arriving ? '' : undefined}
            className={cn(
                'group/inside grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]',
                'pt-[max(10px,var(--inset-top))] pr-[max(10px,env(safe-area-inset-right))] pb-[max(10px,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)]',
                'max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)_auto] max-md:pt-[var(--inset-top)] max-md:pr-[env(safe-area-inset-right)] max-md:pb-0',
            )}
        >
            <TitleBar community={community} />
            <aside
                className={cn(
                    'z-1 flex flex-col gap-[22px] px-3.5 pt-4 pb-1.5',
                    "before:order-1 before:-mx-3.5 before:flex-1 before:content-[''] before:bg-dots",
                    'before:[mask-image:linear-gradient(152deg,transparent_19%,#0009_74%,transparent_99%)]',
                    'max-md:flex-row max-md:items-center max-md:gap-2 max-md:px-4 max-md:py-0 max-md:before:hidden',
                    'max-xs:gap-1 max-xs:px-2.5',
                    arriving && 'motion-safe:animate-[slide-rail_430ms_20ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                    arriving && 'max-md:motion-safe:[animation-name:slide-bar]',
                )}
            >
                <div className="max-md:contents md:wco:hidden">
                    <BrandLink className="w-fit max-md:min-h-11 max-md:flex-none max-md:text-[17px]" />
                    <div
                        className={cn(
                            'min-w-0 text-[14px] wrap-anywhere',
                            'md:mt-0.5 md:pr-2.5 md:pl-[46px] md:leading-snug md:font-medium md:text-sub',
                            'max-md:flex-1 max-md:truncate max-md:border-l max-md:border-edge max-md:pl-3 max-md:leading-[1.4] max-md:font-semibold max-xs:pl-2',
                        )}
                        title={community ?? undefined}
                    >
                        {community}
                    </div>
                </div>
                {person && <NoteSearch key={person.id} />}
                <div className="-mt-3 flex flex-none flex-col max-md:hidden">
                    {rail.map(({ href, icon, label, current }, index) => (
                        <RailLink
                            key={href}
                            href={href}
                            prefetch
                            current={current}
                            place={index + 1}
                            className="font-semibold"
                            icon={<Icon name={icon} className={cn(!current && 'text-sub')} />}
                        >
                            {label}
                        </RailLink>
                    ))}
                </div>
                <div className="-mt-3 flex min-h-0 flex-col border-t border-rule pt-2 max-md:hidden">
                    <SpacesNav place={rail.length + 1} />
                </div>
                {person && <AccountMenu name={person.name} isAdmin={admin} />}
            </aside>
            <main
                ref={main}
                tabIndex={-1}
                scroll-region=""
                className={cn(
                    'isolate rounded-pane border border-rule bg-surface shadow-[0_1px_3px_#182b4710] outline-none has-[[aria-haspopup=menu][aria-expanded=true]]:z-2',
                    'max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0',
                    fills
                        ? 'flex min-h-0 flex-col overflow-x-hidden overflow-y-auto max-md:last:pb-[env(safe-area-inset-bottom)]'
                        : cn(
                              'flex flex-col items-center overflow-auto p-8',
                              "before:content-[''] after:flex-[1.4] after:content-['']",
                              startsAtTop
                                  ? 'before:h-[clamp(0px,calc(14vh-42px),104px)] before:flex-none max-md:before:h-2.5'
                                  : 'before:flex-1',
                              'max-md:px-5 max-md:pt-[22px] max-md:pb-[22px] max-xs:px-4',
                          ),
                    arriving && 'motion-safe:animate-[unfold_540ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                )}
            >
                {fills && <UnsavedText />}
                {children}
            </main>
            {lost &&
                createPortal(
                    <div
                        role="status"
                        className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+24px)] z-10 mx-auto flex w-fit items-center gap-2 rounded-field bg-ink px-4 py-2.5 text-left text-[15px] font-medium text-surface max-md:bottom-[calc(env(safe-area-inset-bottom)+76px)]"
                    >
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-amber" />
                        {lost.offline ? copy.offline : copy.screenFailed}
                        {lost.retry && (
                            <Button
                                variant="link"
                                className="-mr-2 text-[15px] font-semibold text-surface hover:bg-surface/15"
                                onClick={lost.retry}
                            >
                                {copy.retryCard}
                            </Button>
                        )}
                    </div>,
                    lost.over,
                )}
            {!reading && (
                <PhoneTabs
                    at={
                        onHome
                            ? 'inbox'
                            : onWork
                              ? 'work'
                              : onPeople
                                ? 'members'
                                : page.url.startsWith('/spaces')
                                  ? 'spaces'
                                  : null
                    }
                    className="group-has-[main_:is(textarea,[contenteditable=true],input:not([type=radio],[type=checkbox])):focus]/inside:hidden"
                />
            )}
        </div>
    );
}
