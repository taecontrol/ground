import { Head, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Notifications } from '@/components/account/Notifications';
import { SecurityHistory } from '@/components/account/SecurityHistory';
import { Standstill } from '@/components/outside/Standstill';
import { Passkeys } from '@/components/passkeys/Passkeys';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect } from '@/components/ui/Dialog';
import { Email } from '@/components/ui/Email';
import { Loading } from '@/components/ui/Loading';
import { Callout, Message } from '@/components/ui/Message';
import { Facts, Page, PageHeader, Section } from '@/components/ui/Page';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { Outside } from '@/layouts/Outside';
import { reread, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { endNotifications } from '@/lib/notifications';
import { forgetSeen } from '@/lib/seen';
import { forgetUnsaved } from '@/lib/unsaved';
import { MemberWebhook } from '@/components/MemberWebhook';
import type { Webhook, Keyring, ListedSecurityEvent, SharedProps, Standing } from '@/types';

const SECURITY = ['passkeys', 'link', 'history'];

interface Props extends SharedProps, Keyring {
    webhook: Webhook | null;
    standing?: Standing;
    history: ListedSecurityEvent[];
}

export default function Account() {
    const { copy } = useLocale();
    const { community, person, standing, webhook, passkeys, link, history, is_admin } = usePage<Props>().props;
    const [confirming, setConfirming] = useState(false);
    const [problem, setProblem] = useState<'failure' | 'unconfirmed' | null>(null);
    const [left, setLeft] = useState<string | null>(null);
    const name = community ?? '';

    async function leave() {
        const reply = await send('delete', `/account/${person?.id}`);
        if (reply.ok) {
            forgetUnsaved();
            forgetSeen();
            endNotifications();
            setLeft(name);
            return;
        }
        setConfirming(false);
        setProblem((await reread()) ? 'failure' : 'unconfirmed');
    }

    if (left !== null) {
        const departed = fill(copy.departed, { community: left });

        return (
            <Outside scene="steps">
                <Head title={`${departed} · Ground`} />
                <Standstill title={departed} />
            </Outside>
        );
    }

    return (
        <Inside admin={standing?.is_admin ?? is_admin === true} startsAtTop>
            <Head title={`${copy.account} · Ground`} />
            <Page className="py-2">
                <PageHeader title={copy.account} backLabel={name} />
                <Facts
                    facts={[
                        { icon: 'user', term: copy.name, detail: person?.name },
                        { icon: 'mail', term: copy.email, detail: person && <Email address={person.email} /> },
                    ]}
                />
                {!standing && <Loading shape="list" className="border-t border-rule" />}
                {standing && (
                    <>
                        {person && <MemberWebhook member={person.id} hook={webhook} />}
                        <Notifications />
                        <Passkeys passkeys={passkeys} link={link} reload={SECURITY} />
                        <SecurityHistory events={history} />
                        {!standing.alone && (
                            <Section
                                id="way-out-title"
                                icon="exit"
                                title={fill(copy.leave, { community: name })}
                                className="mt-[22px]"
                            >
                                {standing.only_admin ? (
                                    <Callout className="mt-3 ml-8">{copy.onlyAdmin}</Callout>
                                ) : (
                                    <div
                                        className={cn(
                                            'mt-3 ml-8 flex items-center gap-[18px] rounded-field py-3.5 pr-3.5 pl-4',
                                            'border border-[color-mix(in_srgb,var(--color-red)_30%,var(--color-surface))]',
                                            'max-md:flex-col max-md:items-stretch max-md:gap-3',
                                        )}
                                    >
                                        <p className="min-w-0 flex-1 text-[14.5px] leading-[1.45] wrap-anywhere">
                                            {fill(copy.leaveEffect, { community: name })}
                                        </p>
                                        <Button
                                            className={cn(
                                                'max-w-1/2 flex-none bg-blush px-4 wrap-anywhere text-red max-md:max-w-none',
                                                'hover:bg-[color-mix(in_srgb,var(--color-red)_6%,var(--color-blush))]',
                                            )}
                                            aria-haspopup="dialog"
                                            onClick={() => setConfirming(true)}
                                        >
                                            {fill(copy.leave, { community: name })}
                                        </Button>
                                    </div>
                                )}
                            </Section>
                        )}
                    </>
                )}
                {problem && (
                    <Message problem className="mt-4">
                        {copy[problem]}
                    </Message>
                )}
                {confirming && (
                    <Dialog
                        title={fill(copy.leaveTitle, { community: name })}
                        icon="exit"
                        described
                        onClose={() => setConfirming(false)}
                    >
                        <DialogEffect className="mt-2.5">{copy.leaveSure}</DialogEffect>
                        <Choices
                            label={fill(copy.leave, { community: name })}
                            onConfirm={leave}
                            onCancel={() => setConfirming(false)}
                        />
                    </Dialog>
                )}
            </Page>
        </Inside>
    );
}
