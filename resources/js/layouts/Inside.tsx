import { Link, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Logo } from '@/components/Brand';
import { Icon } from '@/components/Icon';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { useLocale } from '@/i18n/locale';
import { useHistoryOf } from '@/lib/history';
import { takeArrival } from '@/lib/motion';
import type { SharedProps } from '@/types';

export function Inside({ admin, children }: { admin: boolean; children: ReactNode }) {
    const page = usePage<SharedProps>();
    const { community, person } = page.props;
    const { copy } = useLocale();
    const [arriving] = useState(takeArrival);
    useHistoryOf(`${person?.id}:${admin ? 'admin' : 'person'}`);
    const long = (community ?? '').length + (person?.name ?? '').length > 27;

    return (
        <div className={`ground inside${arriving ? ' arriving' : ''}`}>
            <aside className={`rail${long ? ' long' : ''}`}>
                <Link href="/" className="brand">
                    <Logo />
                </Link>
                <div className="identity">
                    <Icon name="community" />
                    <div>
                        <span>{community}</span>
                    </div>
                </div>
                <Link
                    href="/people"
                    className="people-nav"
                    aria-current={page.url.startsWith('/people') ? 'page' : undefined}
                    aria-label={copy.people}
                >
                    <Icon name="people" />
                    <span>{copy.people}</span>
                </Link>
                {person && <Account name={person.name} isAdmin={admin} />}
            </aside>
            <main tabIndex={-1}>{children}</main>
        </div>
    );
}

function Account({ name, isAdmin }: { name: string; isAdmin: boolean }) {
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
        <div className="account" ref={account}>
            <button
                ref={profile}
                type="button"
                className="profile"
                aria-label={name}
                aria-expanded={open}
                aria-controls="account-menu"
                onClick={() => setOpen(!open)}
            >
                <Icon name="user" className="user" />
                <span>
                    {name}
                    {isAdmin && <small>{copy.role}</small>}
                </span>
                <Icon name="arrows" />
            </button>
            <div id="account-menu" className="menu fresh" hidden={!open}>
                <Link href="/account" as="button" onClick={() => setOpen(false)}>
                    <Icon name="user" />
                    {copy.account}
                </Link>
                <Link href="/about" as="button" onClick={() => setOpen(false)}>
                    <Icon name="info" />
                    {copy.about}
                </Link>
                <LanguageSwitch />
                <Link href="/sign-out" method="post" as="button" onNetworkError={() => window.location.assign('/')}>
                    <Icon name="exit" />
                    {copy.signOut}
                </Link>
            </div>
        </div>
    );
}
