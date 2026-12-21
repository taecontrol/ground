import { Head, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Outside } from '@/layouts/Outside';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Title } from '@/components/outside/Title';
import { Button } from '@/components/ui/Button';
import { Message } from '@/components/ui/Message';
import { OutsideChoice, OutsideChoiceList } from '@/components/ui/OutsideChoice';
import { StepCount } from '@/components/ui/StepCount';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import type { Grant, SharedProps } from '@/types';

interface Props extends SharedProps {
    ticket: string;
    client: string;
    publisher: string | null;
    callback: string;
    destination: string;
    local: boolean;
    agents: { id: number; name: string; spaces: { name: string; access: Grant }[] }[];
}

export default function Consent() {
    const { ticket, client, publisher, community, agents, callback, destination, local } = usePage<Props>().props;
    const { copy } = useLocale();
    const [selected, select] = useState<number | null>(agents[0]?.id ?? null);
    const [name, setName] = useState('');
    const [review, setReview] = useState(false);
    const [expiry, setExpiry] = useState('90');
    const [invalid, setInvalid] = useState(false);
    const [pending, setPending] = useState(false);
    const [problem, setProblem] = useState<'consentFailed' | 'agentSuspended' | null>(null);
    const agent = agents.find((a) => a.id === selected);
    const title = review
        ? fill(copy.connectAgent, { client, agent: agent?.name ?? name.trim() })
        : agents.length
          ? fill(copy.chooseAgent, { client })
          : copy.firstAgent;
    function step(next: boolean) {
        if (
            next &&
            !agent &&
            /^[\p{Z}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]*$|[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)
        ) {
            setInvalid(true);
            document.getElementById('agent-name')?.focus();
            return;
        }
        setReview(next);
        setProblem(null);
        requestAnimationFrame(() => document.getElementById('consent')?.focus());
    }
    async function decide(decision: 'approve' | 'cancel') {
        if (pending) return;
        setPending(true);
        const data =
            decision === 'cancel'
                ? { ticket, decision }
                : { ticket, decision, expiry, ...(agent ? { agent: agent.id } : { name: name.trim() }) };
        const reply = await send<{ redirect: string }>('post', '/oauth/authorize', data);
        if (reply.ok && reply.body?.redirect) {
            window.location.replace(reply.body.redirect);
            return;
        }
        setProblem(reply.status === 409 ? 'agentSuspended' : 'consentFailed');
        setPending(false);
    }
    return (
        <Outside scene="steps" sunk={review ? 2 : 1}>
            <Head title={copy.connections + ' · Ground'} />
            <section className="w-full max-w-[460px] shrink-0 wrap-anywhere" data-snug>
                <StepCount number={review ? 2 : 1} total={2} className="text-sky" />
                <Title id="consent" className="text-[40px] text-balance max-md:text-[32px]">
                    {title}
                </Title>
                <p className="mt-3 text-[17px] text-sky">
                    {!agents.length && !review && <bdi>{client} · </bdi>}
                    {community} · {destination} ·{' '}
                    {publisher ? <bdi className="font-mono">{publisher}</bdi> : copy.claimedName}
                </p>
                <p className="mt-1 text-[15px] text-white">
                    {local ? copy.localCallback : copy.callback} <bdi className="font-mono">{callback}</bdi>
                </p>
                <fieldset disabled={pending} className="mt-6 min-w-0">
                    {!review ? (
                        <>
                            <legend className="sr-only">{title}</legend>
                            {agents.length > 0 && (
                                <>
                                    <OutsideChoiceList>
                                        {agents.map((a) => (
                                            <OutsideChoice
                                                key={a.id}
                                                name="agent"
                                                checked={a.id === selected}
                                                select={() => select(a.id)}
                                            >
                                                <bdi>{a.name}</bdi>
                                                <span className="ml-auto shrink-0 text-[15px] font-normal text-sky">
                                                    {a.spaces.length === 0
                                                        ? copy.noAccess
                                                        : a.spaces.length === 1
                                                          ? copy.oneSpace
                                                          : a.spaces.length + ' ' + copy.spaces}
                                                </span>
                                            </OutsideChoice>
                                        ))}
                                    </OutsideChoiceList>
                                    <div className="mt-1 p-1">
                                        <OutsideChoice name="agent" checked={!agent} select={() => select(null)}>
                                            {copy.createAgent}
                                        </OutsideChoice>
                                    </div>
                                </>
                            )}
                            {!agent && (
                                <TextField
                                    className="mt-3"
                                    name="agent-name"
                                    surface="outside"
                                    autoComplete="off"
                                    maxLength={120}
                                    label={copy.agentLabel}
                                    value={name}
                                    onChange={(s) => {
                                        setName(s);
                                        setInvalid(false);
                                    }}
                                    error={
                                        invalid ? (name.trim() ? copy.agentNameInvalid : copy.keyNameRequired) : null
                                    }
                                    help={copy.needsSpaces}
                                    onSubmit={() => step(true)}
                                />
                            )}
                        </>
                    ) : (
                        <>
                            <legend className="sr-only">{copy.connectionExpiry}</legend>
                            <div className="rounded-field bg-field p-4 text-left">
                                {agent?.spaces.length ? (
                                    <>
                                        <ul className="max-h-44 overflow-y-auto">
                                            {agent.spaces.map((s, i) => (
                                                <li className="flex justify-between gap-2 py-1 font-semibold" key={i}>
                                                    <bdi>{s.name}</bdi>
                                                    <span className="shrink-0 font-normal text-sky">
                                                        {s.access === 'write' ? copy.canWrite : copy.canRead}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                        <p className="mt-3 border-t border-white/30 pt-3 text-white">
                                            {fill(copy.unchangedAccess, { client, name: agent.name })}
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <strong>{copy.noSpaceAccess}</strong>
                                        <p className="mt-3 border-t border-white/30 pt-3 text-focus">
                                            {copy.needsSpaces}
                                        </p>
                                    </>
                                )}
                            </div>
                            <p className="mt-5 font-semibold text-white">{copy.connectionExpiry}</p>
                            <div className="mt-2 grid grid-cols-[1fr_1.22fr] gap-2 p-1">
                                <OutsideChoice
                                    compact
                                    name="expiry"
                                    checked={expiry === '90'}
                                    select={() => setExpiry('90')}
                                >
                                    {copy.ninetyDays}
                                </OutsideChoice>
                                <OutsideChoice
                                    compact
                                    name="expiry"
                                    checked={expiry === 'never'}
                                    select={() => setExpiry('never')}
                                >
                                    {copy.noExpiry}
                                </OutsideChoice>
                            </div>
                        </>
                    )}
                </fieldset>
                {problem && (
                    <Message problem className="mt-3">
                        {copy[problem]}
                    </Message>
                )}
                <RaisedButton
                    icon={review ? 'check' : 'back'}
                    trailing={!review}
                    label={review ? (agent ? copy.authorize : copy.createAndAuthorize) : copy.next}
                    disabled={pending}
                    onPress={() => (review ? decide('approve') : step(true))}
                />
                <div className="mt-4 flex justify-center gap-3">
                    {review && (
                        <Button variant="outside" disabled={pending} onClick={() => step(false)}>
                            {copy.back}
                        </Button>
                    )}
                    <Button variant="outside" disabled={pending} onClick={() => decide('cancel')}>
                        {copy.cancel}
                    </Button>
                </div>
            </section>
        </Outside>
    );
}
