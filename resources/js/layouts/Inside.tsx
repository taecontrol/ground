import { Link, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { BrandLink } from '@/components/brand/Brand';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { useHistoryOf } from '@/lib/history';
import { takeArrival } from '@/lib/motion';
import type { SharedProps } from '@/types';

interface Props {
    admin: boolean;
    startsAtTop?: boolean;
    children: ReactNode;
}

export function Inside({ admin, startsAtTop = false, children }: Props) {
    const page = usePage<SharedProps>();
    const { community, person } = page.props;
    const { copy } = useLocale();
    const [arriving] = useState(takeArrival);
    useHistoryOf(`${person?.id}:${admin ? 'admin' : 'person'}`);
    const long = (community ?? '').length + (person?.name ?? '').length > 27;
    const onPeople = page.url.startsWith('/people');

    return (
        <div
            data-arriving={arriving ? '' : undefined}
            className={cn(
                'group/inside grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] py-2.5 pr-2.5',
                'max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)] max-md:p-0',
            )}
        >
            <aside
                className={cn(
                    'z-1 flex flex-col gap-[22px] px-3.5 pt-4 pb-1.5',
                    "before:order-1 before:-mx-3.5 before:flex-1 before:content-[''] before:bg-dots",
                    'before:[mask-image:linear-gradient(152deg,transparent_19%,#0009_74%,transparent_99%)]',
                    'max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-3 max-md:before:hidden',
                    long
                        ? 'max-md:grid max-md:grid-cols-[1fr_1.08fr] max-md:gap-x-3.5 max-md:px-[17px] max-md:py-3.5'
                        : 'max-md:px-4 max-md:py-2 max-xs:gap-2 max-xs:px-3 max-[375px]:gap-[5px] max-[375px]:px-2.5',
                    arriving && 'motion-safe:animate-[slide-rail_430ms_20ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                    arriving && 'max-md:motion-safe:[animation-name:slide-bar]',
                )}
            >
                <BrandLink className={cn(long && 'max-md:col-start-1 max-md:row-start-1 max-md:justify-self-start')} />
                <div
                    className={cn(
                        'flex items-start gap-2.5 border-t border-rule px-2.5 pt-[19px]',
                        'text-left text-[15px] leading-[1.4] font-[560] wrap-anywhere',
                        'max-md:flex-auto max-md:border-t-0 max-md:p-0 max-md:text-[14px]',
                        long
                            ? 'max-md:leading-[1.35]'
                            : 'max-md:border-l max-md:border-l-[#bcc8dc] max-md:pl-3 max-xs:pl-2 max-[375px]:hidden',
                    )}
                >
                    <Icon name="community" className="mt-px text-sub max-md:hidden" />
                    <div className="min-w-0">
                        <span>{community}</span>
                    </div>
                </div>
                <Link
                    href="/people"
                    className={cn(
                        'flex min-h-[42px] items-center gap-2.5 rounded-button px-2.5 text-[15px] leading-[1.35] font-[550]',
                        '-mt-3 max-md:my-[-2px] max-md:min-h-11 max-md:min-w-11 max-md:justify-center max-md:p-0',
                        long && 'max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end',
                        onPeople ? 'bg-[#dce5f5] text-blue' : 'hover:bg-tint',
                    )}
                    aria-current={onPeople ? 'page' : undefined}
                    aria-label={copy.people}
                >
                    <Icon name="people" className={cn('max-md:size-[21px]', !onPeople && 'text-sub')} />
                    <span className="max-md:hidden">{copy.people}</span>
                </Link>
                {person && <Account name={person.name} isAdmin={admin} long={long} />}
            </aside>
            <main
                tabIndex={-1}
                className={cn(
                    'flex flex-col items-center overflow-auto rounded-pane border border-[#cfd8e6] bg-white p-8',
                    'shadow-[0_1px_3px_#182b4710] outline-none',
                    "before:content-[''] after:flex-[1.4] after:content-['']",
                    startsAtTop
                        ? 'before:h-[clamp(0px,calc(14vh-42px),104px)] before:flex-none max-md:before:h-2.5'
                        : 'before:flex-1',
                    'max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:px-5 max-md:py-[22px] max-xs:px-4',
                    arriving && 'motion-safe:animate-[unfold_540ms_cubic-bezier(0.22,0.8,0.22,1)_both]',
                )}
            >
                {children}
            </main>
        </div>
    );
}

function MenuItem({
    icon,
    children,
    ...link
}: { icon: IconName; children: ReactNode } & Omit<ComponentProps<typeof Link>, 'as' | 'className' | 'children'>) {
    return (
        <Link
            as="button"
            className={cn(
                pressable,
                'w-full justify-start gap-[11px] p-[11px] text-[15px] font-[500] hover:bg-[#e2e9f6]',
            )}
            {...link}
        >
            <Icon name={icon} className="text-sub" />
            {children}
        </Link>
    );
}

function Account({ name, isAdmin, long }: { name: string; isAdmin: boolean; long: boolean }) {
    const { copy } = useLocale();
    const [open, setOpen] = useState(false);
    const account = useRef<HTMLDivElement>(null);
    const profile = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) {
            return;
        }
        const closeOutside = (event: Event) => {
            if (!account.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                profile.current?.focus();
            }
        };
        document.addEventListener('click', closeOutside);
        document.addEventListener('focusin', closeOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('click', closeOutside);
            document.removeEventListener('focusin', closeOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [open]);

    return (
        <div
            className={cn(
                'relative order-2 border-t border-rule pt-2.5',
                'max-md:mr-[-6px] max-md:ml-auto max-md:border-t-0 max-md:p-0',
                long && 'max-md:border-l max-md:border-l-[#c3cfe1] max-md:pl-2',
            )}
            ref={account}
        >
            <button
                ref={profile}
                type="button"
                className={cn(
                    pressable,
                    'group flex w-full gap-2.5 px-2.5 py-[9px] text-left text-[15px] font-[560] wrap-anywhere',
                    'hover:bg-[#e2e9f6] aria-expanded:bg-[#dce5f5] aria-expanded:hover:bg-[#e2e9f6]',
                    'max-md:gap-1.5 max-md:px-1.5 max-md:py-1',
                    long ? 'max-md:text-[13px]' : 'max-md:text-[14px]',
                )}
                aria-label={name}
                aria-expanded={open}
                aria-controls="account-menu"
                onClick={() => setOpen(!open)}
            >
                <Icon
                    name="user"
                    className={cn(
                        'size-[34px] rounded-full bg-[#d9e3ff] p-[7px] text-[#244dbe]',
                        'group-aria-expanded:bg-white max-md:hidden',
                    )}
                />
                <span className="flex-1">
                    {name}
                    {isAdmin && (
                        <small className="mt-px block text-[13px] font-[450] text-sub max-md:text-[12px]">
                            {copy.role}
                        </small>
                    )}
                </span>
                <Icon name="arrows" className="text-sub" />
            </button>
            <div
                id="account-menu"
                className={cn(
                    'absolute bottom-full left-0 z-2 w-[266px] rounded-[19px] border border-[#c5cede] bg-white p-1.5',
                    'shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]',
                    'max-md:top-[calc(100%+6px)] max-md:right-0 max-md:bottom-auto max-md:left-auto',
                    open && 'motion-safe:animate-[open_150ms_both]',
                )}
                hidden={!open}
            >
                <MenuItem icon="user" href="/account" onClick={() => setOpen(false)}>
                    {copy.account}
                </MenuItem>
                <MenuItem icon="info" href="/about" onClick={() => setOpen(false)}>
                    {copy.about}
                </MenuItem>
                <LanguageSwitch surface="inside" />
                <MenuItem icon="exit" href="/sign-out" method="post" onNetworkError={() => window.location.assign('/')}>
                    {copy.signOut}
                </MenuItem>
            </div>
        </div>
    );
}
