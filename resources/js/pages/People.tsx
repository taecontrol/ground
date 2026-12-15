import { Head, router, usePage } from '@inertiajs/react';
import { Button } from '@ui-sdk/react/button';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Stack } from '@/components/Drawings';
import { Email } from '@/components/Email';
import { Icon } from '@/components/Icon';
import { CreateLink, InviteDialog } from '@/components/Invite';
import { Message } from '@/components/Message';
import { Choices, Initials, Task } from '@/components/Task';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { reread, send } from '@/lib/api';
import { day } from '@/lib/dates';
import type { ListedPerson, Listing, NewLink, PendingLink, SharedProps } from '@/types';

type Section = 'members' | 'links' | 'former';

type Open =
    | { kind: 'invite'; link: NewLink }
    | { kind: 'revoke'; link: PendingLink }
    | { kind: 'manage' | 'remove'; person: ListedPerson };

interface Props extends SharedProps {
    listing: Listing;
}

const sections: Section[] = ['members', 'links', 'former'];

export default function People() {
    const { listing, community } = usePage<Props>().props;
    const { copy, locale } = useLocale();
    const [section, setSection] = useState<Section>('members');
    const [open, setOpen] = useState<Open | null>(null);
    const [problem, setProblem] = useState<'actionFailed' | 'unconfirmed' | null>(null);
    const closing = useRef(false);
    const { people, alone, only_admin: onlyAdmin } = listing;
    const links = listing.links ?? [];
    const former = listing.former ?? [];
    const admin = listing.is_admin;
    const name = community ?? '';
    const tabbed = admin && !alone;
    const shown = alone ? 'links' : tabbed ? section : 'members';

    useEffect(() => {
        if (closing.current && !open && !document.activeElement?.closest('main, .rail')) {
            document.querySelector('main')?.focus({ preventScroll: true });
        }
        closing.current = open !== null;
    }, [open]);

    async function created(link: NewLink | null) {
        setSection('links');
        if (link) {
            setOpen({ kind: 'invite', link });
        }
        const fresh = await reread();
        setProblem(!fresh ? 'unconfirmed' : link ? null : 'actionFailed');
    }

    async function change(method: 'post' | 'delete', url: string, endsOwnRights = false) {
        const started = open;
        const reply = await send(method, url);
        if (reply.ok && endsOwnRights) {
            router.clearHistory();
        }
        const fresh = await reread();
        setProblem(!fresh ? 'unconfirmed' : reply.ok ? null : 'actionFailed');
        setOpen((now) => (now === started ? null : now));
    }

    function choose(next: Section) {
        setSection(next);
        document.getElementById(next)?.focus();
    }

    function move(event: KeyboardEvent, index: number) {
        const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
        if (next !== undefined) {
            event.preventDefault();
            choose(sections[next]);
        }
    }

    const dates = (link: PendingLink) => (
        <>
            <span>{fill(copy.created, { date: day(link.created_at, locale) })}</span>
            <span>{fill(copy.expires, { date: day(link.expires_at, locale) })}</span>
        </>
    );

    const dialog = open && (
        <>
            {open.kind === 'invite' && <InviteDialog link={open.link} onClose={() => setOpen(null)} />}
            {open.kind === 'revoke' && (
                <Task kind="revoke" title={copy.revokeTitle} icon="link" onClose={() => setOpen(null)}>
                    <div className="subject">
                        <strong>{fill(copy.linkBy, { name: open.link.created_by })}</strong>
                        <p className="link-dates">{dates(open.link)}</p>
                    </div>
                    <Choices
                        label={copy.revoke}
                        onConfirm={() => change('delete', `/invites/${open.link.id}`)}
                        onCancel={() => setOpen(null)}
                    />
                </Task>
            )}
            {(open.kind === 'manage' || open.kind === 'remove') && (
                <Task
                    kind={open.kind}
                    title={open.kind === 'manage' ? copy.personActions : copy.removeTitle}
                    described={open.kind === 'remove'}
                    onClose={() => setOpen(null)}
                >
                    <div className="subject card">
                        <Initials name={open.person.name} />
                        <div>
                            <strong>{open.person.name}</strong>
                            {open.person.email && <Email address={open.person.email} />}
                        </div>
                    </div>
                    {open.kind === 'manage' ? (
                        <div className="decisions">
                            <Button
                                className="action"
                                pendingAnnouncement={copy.role}
                                onClick={() =>
                                    change(
                                        open.person.is_admin ? 'delete' : 'post',
                                        `/people/${open.person.id}/admin`,
                                        open.person.is_you,
                                    )
                                }
                            >
                                <Icon name="shield" />
                                {open.person.is_you ? copy.resign : open.person.is_admin ? copy.demote : copy.promote}
                            </Button>
                            {!open.person.is_you && (
                                <button
                                    type="button"
                                    className="action danger"
                                    onClick={() => setOpen({ kind: 'remove', person: open.person })}
                                >
                                    <Icon name="remove" />
                                    {fill(copy.removeFrom, { community: name })}
                                    <Icon name="next" />
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                            <p id="effect">{fill(copy.removeBody, { community: name })}</p>
                            <Choices
                                label={copy.removeButton}
                                onConfirm={() => change('delete', `/people/${open.person.id}`)}
                                onCancel={() => setOpen(null)}
                            />
                        </>
                    )}
                </Task>
            )}
        </>
    );

    if (alone && !links.length) {
        return (
            <Inside admin={admin}>
                <Head title={`${copy.people} · Ground`} />
                <section className="empty people-home">
                    <div className="drawing">
                        <Stack layers={1} />
                    </div>
                    <h1>{copy.alone}</h1>
                    <CreateLink onCreated={created} />
                    {problem && <Message problem>{copy[problem]}</Message>}
                    {dialog}
                </section>
            </Inside>
        );
    }

    return (
        <Inside admin={admin}>
            <Head title={`${copy.people} · Ground`} />
            <section className="directory">
                <div className="page-top">
                    <h1>{copy.people}</h1>
                    {admin && <CreateLink onCreated={created} />}
                </div>
                {problem && <Message problem>{copy[problem]}</Message>}
                {tabbed && (
                    <div className="sections" role="tablist" aria-label={copy.people}>
                        {sections.map((item, index) => (
                            <button
                                key={item}
                                type="button"
                                id={item}
                                role="tab"
                                aria-controls="listing"
                                tabIndex={section === item ? 0 : -1}
                                aria-selected={section === item}
                                onClick={() => choose(item)}
                                onKeyDown={(event) => move(event, index)}
                            >
                                {copy[item]}
                            </button>
                        ))}
                    </div>
                )}
                {alone && <h2 className="pending">{copy.pending}</h2>}
                <div
                    key={shown}
                    id="listing"
                    role={tabbed ? 'tabpanel' : undefined}
                    aria-labelledby={tabbed ? section : undefined}
                >
                    {shown === 'members' && (
                        <ul>
                            {people.map((person) => {
                                const manageable = admin && !(onlyAdmin && person.is_you);
                                const row = (
                                    <>
                                        <Initials name={person.name} />
                                        <span className="row-info">
                                            <strong>
                                                {person.name}
                                                {person.is_you && <span className="you"> · {copy.you}</span>}
                                            </strong>
                                            {person.email && <Email address={person.email} />}
                                        </span>
                                        {person.is_admin && (
                                            <span className="role">
                                                <Icon name="shield" />
                                                {copy.role}
                                            </span>
                                        )}
                                        {manageable && <Icon name="next" />}
                                    </>
                                );

                                return (
                                    <li key={person.id}>
                                        {manageable ? (
                                            <button
                                                type="button"
                                                className="row"
                                                aria-haspopup="dialog"
                                                onClick={() => setOpen({ kind: 'manage', person })}
                                            >
                                                {row}
                                            </button>
                                        ) : (
                                            <div className="row">{row}</div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {shown === 'links' &&
                        (links.length ? (
                            <ul>
                                {links.map((link) => (
                                    <li key={link.id}>
                                        <button
                                            type="button"
                                            className="row link-row"
                                            aria-haspopup="dialog"
                                            onClick={() => setOpen({ kind: 'revoke', link })}
                                        >
                                            <span className="initials">
                                                <Icon name="link" />
                                            </span>
                                            <span className="row-info">
                                                <strong>{fill(copy.linkBy, { name: link.created_by })}</strong>
                                                <span className="dates">{dates(link)}</span>
                                            </span>
                                            <span className="revoke">{copy.revoke}</span>
                                            <Icon name="next" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <Nothing>{copy.noLinks}</Nothing>
                        ))}
                    {shown === 'former' &&
                        (former.length ? (
                            <ul>
                                {former.map((person) => (
                                    <li key={person.id}>
                                        <div className="row">
                                            <Initials name={person.name} />
                                            <span className="row-info">
                                                <strong>{person.name}</strong>
                                                <span className="dates">
                                                    <span>
                                                        {person.removed_by
                                                            ? fill(copy.removedBy, { name: person.removed_by })
                                                            : copy.left}
                                                    </span>
                                                    <span>{day(person.ended_at, locale)}</span>
                                                </span>
                                            </span>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <Nothing>{copy.noFormer}</Nothing>
                        ))}
                </div>
                {dialog}
            </section>
        </Inside>
    );
}

function Nothing({ children }: { children: string }) {
    return (
        <div className="intro-empty">
            <div className="drawing">
                <Stack layers={1} />
            </div>
            <h2>{children}</h2>
        </div>
    );
}
