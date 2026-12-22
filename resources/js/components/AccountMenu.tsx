import { Link, router } from '@inertiajs/react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { InstallSteps } from '@/components/InstallSteps';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { pressable } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect } from '@/components/ui/Dialog';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { useCloseRequest } from '@/lib/closeRequest';
import { showInstallPrompt, useInstallOffer } from '@/lib/install';
import { forgetUnsaved, hasUnsaved } from '@/lib/unsaved';

const menuItem = cn(pressable, 'w-full justify-start gap-[11px] p-[11px] text-[15px] font-medium hover:bg-hover');

function MenuItem({
    icon,
    children,
    ...link
}: { icon: IconName; children: ReactNode } & Omit<ComponentProps<typeof Link>, 'as' | 'className' | 'children'>) {
    return (
        <Link as="button" className={menuItem} {...link}>
            <Icon name={icon} className="text-sub" />
            {children}
        </Link>
    );
}

export function AccountMenu({ name, isAdmin }: { name: string; isAdmin: boolean }) {
    const { copy } = useLocale();
    const offer = useInstallOffer();
    const [open, setOpen] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [steps, setSteps] = useState<'phone' | 'mac' | null>(null);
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

    useCloseRequest(open, () => setOpen(false));

    function signOut() {
        return new Promise<void>((resolve) =>
            router.post('/sign-out', undefined, {
                onSuccess: forgetUnsaved,
                onNetworkError: () => {
                    forgetUnsaved();
                    window.location.assign('/');
                },
                onFinish: () => resolve(),
            }),
        );
    }

    function install() {
        profile.current?.focus();
        setOpen(false);
        if (offer === 'prompt') {
            showInstallPrompt();
        } else {
            setSteps(offer);
        }
    }

    return (
        <div
            className={cn(
                'relative order-2 border-t border-rule pt-2.5',
                'max-md:mr-[-6px] max-md:ml-auto max-md:border-t-0 max-md:p-0',
            )}
            ref={account}
        >
            <button
                ref={profile}
                type="button"
                className={cn(
                    pressable,
                    'group flex w-full gap-2.5 px-2.5 py-[9px] text-left text-[15px] wrap-anywhere',
                    'hover:bg-hover aria-expanded:bg-selected aria-expanded:hover:bg-hover',
                    'max-md:gap-1.5 max-md:px-1.5 max-md:py-1',
                    'max-md:min-h-11 max-md:min-w-11',
                )}
                aria-label={name}
                aria-description={isAdmin ? copy.role : undefined}
                aria-expanded={open}
                aria-controls="account-menu"
                onClick={() => setOpen(!open)}
            >
                <Icon
                    name="user"
                    className={cn(
                        'size-[34px] rounded-full bg-sky p-[7px] text-blue max-md:size-[30px] max-md:p-1.5',
                        'group-aria-expanded:bg-surface',
                    )}
                />
                <span className="flex-1 max-md:hidden">
                    {name}
                    {isAdmin && (
                        <small className="mt-px block text-[13px] font-normal text-sub max-md:text-[12px]">
                            {copy.role}
                        </small>
                    )}
                </span>
                <Icon name="arrows" className="text-sub max-xs:hidden" />
            </button>
            <div
                id="account-menu"
                className={cn(
                    'absolute bottom-full left-0 z-2 max-h-[calc(100dvh-90px-var(--inset-top)-env(safe-area-inset-bottom))] w-[282px] max-w-[calc(100vw-20px)] overflow-y-auto rounded-[19px] border border-edge bg-raised p-1.5',
                    'shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]',
                    'max-md:top-[calc(100%+6px)] max-md:right-0 max-md:bottom-auto max-md:left-auto',
                    open && 'motion-safe:animate-[open_150ms_both]',
                )}
                hidden={!open}
            >
                <MenuItem icon="user" href="/account" prefetch onClick={() => setOpen(false)}>
                    {copy.account}
                </MenuItem>
                <MenuItem icon="info" href="/about" prefetch onClick={() => setOpen(false)}>
                    {copy.about}
                </MenuItem>
                {offer && (
                    <button type="button" className={menuItem} onClick={install}>
                        <Icon name="download" className="text-sub" />
                        {copy.install}
                    </button>
                )}
                <div className="my-[3px] flex items-center justify-between gap-3 border-y border-rule px-1 py-[9px]">
                    <LanguageSwitch surface="inside" />
                    <ThemeSwitch />
                </div>
                <button
                    type="button"
                    className={menuItem}
                    onClick={() => {
                        if (hasUnsaved()) {
                            profile.current?.focus();
                            setOpen(false);
                            setLeaving(true);
                        } else void signOut();
                    }}
                >
                    <Icon name="exit" className="text-sub" />
                    {copy.signOut}
                </button>
            </div>
            {leaving && (
                <Dialog title={copy.signOutUnsaved} icon="exit" described onClose={() => setLeaving(false)}>
                    <DialogEffect className="mt-2.5">{copy.signOutUnsavedEffect}</DialogEffect>
                    <Choices label={copy.signOut} onConfirm={signOut} onCancel={() => setLeaving(false)} />
                </Dialog>
            )}
            {steps && <InstallSteps on={steps} onClose={() => setSteps(null)} />}
        </div>
    );
}
