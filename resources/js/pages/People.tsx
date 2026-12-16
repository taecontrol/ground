import { Head, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Drawing, Stack } from '@/components/brand/Drawings';
import { CreateLink, InviteDialog } from '@/components/people/Invite';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import {
    Choices,
    Dialog,
    DialogActions,
    DialogEffect,
    DialogSubject,
    dialogDetail,
    dialogSubjectName,
} from '@/components/ui/Dialog';
import { Dotted } from '@/components/ui/Dotted';
import { Email } from '@/components/ui/Email';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Page } from '@/components/ui/Page';
import { Row, RowText, rowDetail } from '@/components/ui/Row';
import { Tabs } from '@/components/ui/Tabs';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { reread, send } from '@/lib/api';
import { cn } from '@/lib/cn';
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
    const [problem, setProblem] = useState<'actionFailed' | 'linkLost' | 'unconfirmed' | null>(null);
    const closing = useRef(false);
    const { people, alone, only_admin: onlyAdmin } = listing;
    const links = listing.links ?? [];
    const former = listing.former ?? [];
    const admin = listing.is_admin;
    const name = community ?? '';
    const tabbed = admin && !alone;
    const shown = alone ? 'links' : tabbed ? section : 'members';

    useEffect(() => {
        if (closing.current && !open && !document.activeElement?.closest('main, aside')) {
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
        setProblem(!fresh ? 'unconfirmed' : link ? null : 'linkLost');
    }

    async function change(method: 'post' | 'delete', url: string) {
        const started = open;
        const reply = await send(method, url);
        const fresh = await reread();
        setProblem(!fresh ? 'unconfirmed' : reply.ok ? null : 'actionFailed');
        setOpen((now) => (now === started ? null : now));
    }

    const dates = (link: PendingLink) => [
        fill(copy.created, { date: day(link.created_at, locale) }),
        fill(copy.expires, { date: day(link.expires_at, locale) }),
    ];

    const dialog = open && (
        <>
            {open.kind === 'invite' && <InviteDialog link={open.link} onClose={() => setOpen(null)} />}
            {open.kind === 'revoke' && (
                <Dialog title={copy.revokeTitle} icon="link" onClose={() => setOpen(null)}>
                    <DialogSubject>
                        <strong className={dialogSubjectName}>
                            {fill(copy.linkBy, { name: open.link.created_by })}
                        </strong>
                        <Dotted as="p" items={dates(open.link)} className={dialogDetail} itemClassName="inline-block" />
                    </DialogSubject>
                    <Choices
                        label={copy.revoke}
                        onConfirm={() => change('delete', `/invites/${open.link.id}`)}
                        onCancel={() => setOpen(null)}
                    />
                </Dialog>
            )}
            {(open.kind === 'manage' || open.kind === 'remove') && (
                <Dialog
                    title={open.kind === 'manage' ? copy.personActions : copy.removeTitle}
                    align={open.kind === 'manage' ? 'start' : 'center'}
                    clearsClose={open.kind === 'remove'}
                    described={open.kind === 'remove'}
                    onClose={() => setOpen(null)}
                >
                    <DialogSubject
                        className={cn(
                            'mt-[19px] flex items-center gap-[13px] rounded-field p-[15px] text-left',
                            'bg-[color-mix(in_srgb,var(--color-ink)_5%,white)]',
                        )}
                    >
                        <Avatar name={open.person.name} className="bg-white text-ink" />
                        <div className="min-w-0">
                            <strong className={dialogSubjectName}>{open.person.name}</strong>
                            {open.person.email && (
                                <Email
                                    address={open.person.email}
                                    className="mt-1 block text-[14px] leading-[1.42] text-balance text-sub"
                                />
                            )}
                        </div>
                    </DialogSubject>
                    {open.kind === 'manage' ? (
                        <DialogActions className="mt-3.5">
                            <Button
                                variant="plain"
                                size="lg"
                                className={decision}
                                pendingAnnouncement={copy.role}
                                onClick={() =>
                                    change(open.person.is_admin ? 'delete' : 'post', `/people/${open.person.id}/admin`)
                                }
                            >
                                <Icon name="shield" />
                                {open.person.is_you ? copy.resign : open.person.is_admin ? copy.demote : copy.promote}
                            </Button>
                            {!open.person.is_you && (
                                <Button
                                    variant="plain"
                                    size="lg"
                                    className={cn(decision, 'text-red hover:bg-blush')}
                                    onClick={() => setOpen({ kind: 'remove', person: open.person })}
                                >
                                    <Icon name="remove" />
                                    {fill(copy.removeFrom, { community: name })}
                                    <Icon name="next" className="ml-auto" />
                                </Button>
                            )}
                        </DialogActions>
                    ) : (
                        <>
                            <DialogEffect>{fill(copy.removeBody, { community: name })}</DialogEffect>
                            <Choices
                                label={copy.removeButton}
                                onConfirm={() => change('delete', `/people/${open.person.id}`)}
                                onCancel={() => setOpen(null)}
                            />
                        </>
                    )}
                </Dialog>
            )}
        </>
    );

    if (alone && !links.length) {
        return (
            <Inside admin={admin}>
                <Head title={`${copy.people} · Ground`} />
                <EmptyState title={copy.alone} layers={1}>
                    <CreateLink className="mt-6" onCreated={created} />
                    {problem && (
                        <Message problem className="mt-4">
                            {copy[problem]}
                        </Message>
                    )}
                    {dialog}
                </EmptyState>
            </Inside>
        );
    }

    return (
        <Inside admin={admin} startsAtTop>
            <Head title={`${copy.people} · Ground`} />
            <Page width="list">
                <div className="mb-[26px] flex min-h-11 items-center justify-between gap-3 max-md:mb-[17px]">
                    <h1>{copy.people}</h1>
                    {admin && <CreateLink compact onCreated={created} />}
                </div>
                {problem && (
                    <Message problem className="mb-[18px]">
                        {copy[problem]}
                    </Message>
                )}
                {tabbed && (
                    <Tabs
                        label={copy.people}
                        tabs={sections.map((id) => ({ id, label: copy[id] }))}
                        selected={section}
                        controls="listing"
                        onSelect={setSection}
                    />
                )}
                {alone && <h2 className="border-b border-rule pt-2.5 pb-3.5 text-[17px] font-[560]">{copy.pending}</h2>}
                <div
                    key={shown}
                    id="listing"
                    className={cn(!tabbed && !alone && 'border-t border-rule')}
                    role={tabbed ? 'tabpanel' : undefined}
                    aria-labelledby={tabbed ? section : undefined}
                >
                    {shown === 'members' && (
                        <ul>
                            {people.map((person) => (
                                <li key={person.id} className={listed}>
                                    <Row
                                        opens={
                                            admin && !(onlyAdmin && person.is_you)
                                                ? () => setOpen({ kind: 'manage', person })
                                                : undefined
                                        }
                                    >
                                        <Avatar name={person.name} />
                                        <RowText
                                            title={
                                                <>
                                                    {person.name}
                                                    {person.is_you && <span className={rowDetail}> · {copy.you}</span>}
                                                </>
                                            }
                                        >
                                            {person.email && <Email address={person.email} className={rowDetail} />}
                                        </RowText>
                                        {person.is_admin && (
                                            <span
                                                className={cn(
                                                    'flex items-center gap-1.5 text-[14px] font-[520] text-blue',
                                                    'max-md:gap-1 max-md:text-[13px]',
                                                )}
                                            >
                                                <Icon name="shield" className="size-4 max-md:hidden" />
                                                {copy.role}
                                            </span>
                                        )}
                                    </Row>
                                </li>
                            ))}
                        </ul>
                    )}
                    {shown === 'links' &&
                        (links.length ? (
                            <ul>
                                {links.map((link) => (
                                    <li key={link.id} className={listed}>
                                        <Row
                                            opens={() => setOpen({ kind: 'revoke', link })}
                                            arrowClassName="max-md:hidden"
                                        >
                                            <Avatar icon="link" />
                                            <RowText title={fill(copy.linkBy, { name: link.created_by })}>
                                                <Dotted
                                                    items={dates(link)}
                                                    stacksOnPhone
                                                    className={stamps}
                                                    separatorClassName="before:mx-2"
                                                />
                                            </RowText>
                                            <span className="text-[14px] font-[500] text-sub max-md:text-[13px]">
                                                {copy.revoke}
                                            </span>
                                        </Row>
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
                                    <li key={person.id} className={listed}>
                                        <Row>
                                            <Avatar name={person.name} />
                                            <RowText title={person.name}>
                                                <Dotted
                                                    items={[
                                                        person.removed_by
                                                            ? fill(copy.removedBy, { name: person.removed_by })
                                                            : copy.left,
                                                        day(person.ended_at, locale),
                                                    ]}
                                                    stacksOnPhone
                                                    className={stamps}
                                                    separatorClassName="before:mx-2"
                                                />
                                            </RowText>
                                        </Row>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <Nothing>{copy.noFormer}</Nothing>
                        ))}
                </div>
                {dialog}
            </Page>
        </Inside>
    );
}

const listed = 'border-b border-rule';
const stamps = cn(rowDetail, 'max-md:gap-0.5');
const decision = 'gap-[24.5px] pr-[15px] pl-[26.5px] max-md:gap-[21.5px] max-md:pl-[23.5px]';

function Nothing({ children }: { children: string }) {
    return (
        <div className="mx-auto mt-14 max-w-[400px] text-center">
            <Drawing dotted>
                <Stack layers={1} />
            </Drawing>
            <h2 className="text-[22px] font-[560] tracking-[-0.02em]">{children}</h2>
        </div>
    );
}
