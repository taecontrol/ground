import { Link } from '@inertiajs/react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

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

export function AccountMenu({ name, isAdmin, long }: { name: string; isAdmin: boolean; long: boolean }) {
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
