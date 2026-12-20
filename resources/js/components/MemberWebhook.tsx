import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogActions, DialogEffect, dialogNote } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { ActionRow } from '@/components/ui/Row';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { change, type Problem } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import type { ListedAgent, Webhook } from '@/types';

type View = 'manage' | { remove: Webhook } | { domain: string; key: string } | null;

export function MemberWebhook({ member, hook, agent }: { member: number; hook: Webhook | null; agent?: ListedAgent }) {
    const { copy } = useLocale();
    const [view, show] = useState<View>(null);
    const [address, setAddress] = useState('');
    const [invalid, setInvalid] = useState(false);
    const [problem, report] = useState<Problem | null>(null);
    const [saving, setSaving] = useState(false);
    const path = '/members/' + member + '/webhook';
    const reload = agent ? ['listing'] : ['webhook'];
    const fields = { name: agent?.name ?? '', count: String(agent?.grants?.length ?? 0) };
    const reason =
        agent &&
        (!agent.connections?.length
            ? fill(copy.hookOffline, fields)
            : agent.paused || agent.blocked
              ? fill(copy.hookPaused, fields)
              : null);
    const status = reason ? copy.hookSuspended : copy.hookActive;
    const scope = (
        <>
            {reason && <p className="mt-5 font-medium">{reason}</p>}
            <p className="mt-5 text-pretty">{agent ? fill(copy.agentScope, fields) : copy.hookScope}</p>
            <p className="mt-2 text-pretty text-sub">{copy.hookPayload}</p>
        </>
    );
    const message = problem && (
        <Message className="mt-4" problem>
            {copy[problem]}
        </Message>
    );

    function close() {
        if (saving) return;
        setAddress('');
        setInvalid(false);
        if (problem !== 'unconfirmed') report(null);
        show(null);
    }

    async function submit() {
        if (saving) return;
        setSaving(true);
        report(null);
        const reply = await change<Webhook & { key: string }>('post', path, { url: address.trim() }, reload);
        setSaving(false);
        if (reply.ok && reply.body?.key) {
            setAddress('');
            show({ domain: reply.body.domain, key: reply.body.key });
            report(reply.problem);
        } else if (reply.status === 422) {
            setInvalid(true);
            document.getElementById('webhook-url')?.focus();
        } else {
            report(reply.problem ?? 'unconfirmed');
        }
    }

    async function remove(id: string) {
        if (saving) return;
        setSaving(true);
        const reply = await change('delete', path + '/' + id, undefined, reload);
        setSaving(false);
        show(null);
        report(reply.problem);
    }

    if (!view && problem === 'unconfirmed') return message;

    return (
        <div className={agent ? '[&>button]:mt-2' : 'pb-5 text-left text-[15px] leading-snug text-ink [&>button]:mt-1'}>
            <ActionRow
                icon="link"
                title={hook ? status : copy.addWebhook}
                opensDialog
                onClick={() => {
                    report(null);
                    show('manage');
                }}
            >
                {hook ? (
                    <span className="wrap-anywhere">
                        <bdi>{hook.domain}</bdi>
                        {reason && <span className="mt-1 block">{reason}</span>}
                    </span>
                ) : agent ? (
                    fill(copy.hookAgentSummary, fields)
                ) : (
                    copy.hookSummary
                )}
            </ActionRow>
            {!view && message}
            {view === 'manage' && (!hook || saving) && (
                <Dialog
                    title={agent ? fill(copy.addAgentHook, fields) : copy.addOwnHook}
                    subtitle={fill(copy.hookStep, { step: '1' })}
                    align="start"
                    width="form"
                    onClose={close}
                >
                    <TextField
                        name="webhook-url"
                        className="mt-5"
                        label={copy.hookAddress}
                        autoComplete="off"
                        maxLength={2048}
                        value={address}
                        error={invalid ? copy.hookInvalid : null}
                        onChange={(value) => {
                            if (!saving) {
                                setAddress(value);
                                setInvalid(false);
                            }
                        }}
                        onSubmit={submit}
                    />
                    {scope}
                    {message}
                    <DialogActions>
                        <Button variant="primary" disabled={saving} onClick={submit}>
                            {copy.addWebhook}
                        </Button>
                    </DialogActions>
                </Dialog>
            )}
            {view === 'manage' && hook && !saving && (
                <Dialog
                    title={agent ? fill(copy.agentWebhook, fields) : copy.personalWebhook}
                    subtitle={hook.domain}
                    align="start"
                    width="form"
                    onClose={close}
                >
                    {problem && (
                        <Message className="mt-4" problem>
                            {copy.hookAlreadySet}
                        </Message>
                    )}
                    {scope}
                    <p className="mt-5 border-t border-rule pt-4 text-pretty">{copy.hookRecovery}</p>
                    <DialogActions className="mt-3">
                        <Button
                            variant="ghost"
                            className="text-red hover:bg-blush"
                            onClick={() => show({ remove: hook })}
                        >
                            {copy.removeWebhook}
                        </Button>
                    </DialogActions>
                </Dialog>
            )}
            {view &&
                typeof view === 'object' &&
                ('remove' in view ? (
                    <Dialog
                        title={agent ? fill(copy.removeAgentHook, fields) : copy.removeOwnHook}
                        icon="trash"
                        described
                        onClose={close}
                    >
                        <DialogEffect>{fill(copy.stopWebhook, { domain: view.remove.domain })}</DialogEffect>
                        <Choices
                            label={copy.removeWebhook}
                            onConfirm={() => remove(view.remove.id)}
                            onCancel={() => {
                                if (!saving) show('manage');
                            }}
                        />
                    </Dialog>
                ) : (
                    <SigningKey secret={view.key} domain={view.domain} close={close} problem={problem} />
                ))}
        </div>
    );
}

function SigningKey({
    secret,
    domain,
    close,
    problem,
}: {
    secret: string;
    domain: string;
    close: () => void;
    problem: Problem | null;
}) {
    const { copy } = useLocale();
    const shown = useRef<HTMLElement>(null);
    const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

    async function copyKey() {
        const success = await copyText(secret, shown.current).catch(() => false);
        if (!success && shown.current) window.getSelection()?.selectAllChildren(shown.current);
        setResult(success ? 'copied' : 'failed');
    }

    return (
        <Dialog
            title={copy.saveSigningKey}
            subtitle={fill(copy.hookStep, { step: '2' })}
            icon="shield"
            clearsClose
            staysOpen
            onClose={close}
        >
            <p className="mt-4 text-balance">{copy.keyOnce}</p>
            <p className={dialogNote}>{fill(copy.verifyDeliveries, { domain })}</p>
            <code
                ref={shown}
                className="mt-[19px] block rounded-field bg-tint p-[15px] text-[14px] leading-[1.55] text-balance break-all text-deep select-all"
            >
                {secret}
            </code>
            {problem && (
                <Message className="mt-4" problem>
                    {copy[problem]}
                </Message>
            )}
            {result === 'failed' && (
                <p className="mt-2 text-[15px] text-red" role="alert">
                    {copy.copyKeyFailed}
                </p>
            )}
            <DialogActions className="mt-5 grid grid-cols-[3fr_2fr] gap-3">
                <Button variant="primary" size="lg" aria-live="polite" onClick={copyKey}>
                    <Icon name={result === 'copied' ? 'check' : 'copy'} />
                    {result === 'copied' ? copy.copied : copy.copyKey}
                </Button>
                <Button variant="outline" onClick={close}>
                    {copy.done}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
