import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { CopyableCommand } from '@/components/ui/CopyableCommand';
import { Disclosure } from '@/components/ui/Disclosure';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Page } from '@/components/ui/Page';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { clock } from '@/lib/dates';
import type { SetupStatus } from '@/types';
import { RaisedButton } from './RaisedButton';
import { Domain, Title } from './Title';

const POLL_MILLISECONDS = 2000;

interface Props {
    domain: string;
    request: SetupStatus;
    onChange: (request: SetupStatus) => void;
    onEnd: () => void;
}

function readRequest() {
    return send<SetupStatus>('get', '/setup/request', undefined, {}, AbortSignal.timeout(10000));
}

export function Waiting({ domain, request, onChange, onEnd }: Props) {
    const { copy } = useLocale();
    const { reference, expires_at: expiresAt } = request;
    const approved = request.state === 'approved';
    const [original] = useState(reference);
    const actions = useRef<HTMLDivElement>(null);
    const [disconnected, setDisconnected] = useState(false);
    const [replacing, setReplacing] = useState(false);
    const [problem, setProblem] = useState<'replaceUnconfirmed' | 'replaceLimited' | 'replaceFailed' | null>(null);

    useEffect(() => {
        if (approved || replacing) return;
        let stopped = false;
        let timer = window.setTimeout(check, POLL_MILLISECONDS);
        async function check() {
            const reply = await readRequest();
            if (stopped) return;
            if (reply.status === 404) {
                onEnd();
                return;
            }
            setDisconnected(!reply.ok || !reply.body);
            if (reply.ok && reply.body) {
                setProblem((previous) => (previous === 'replaceUnconfirmed' ? 'replaceFailed' : previous));
                if (reply.body.state === 'approved' || reply.body.reference !== reference) {
                    setProblem(null);
                    onChange(reply.body);
                    return;
                }
            }
            timer = window.setTimeout(check, POLL_MILLISECONDS);
        }
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [approved, replacing, reference, onChange, onEnd]);

    async function replace() {
        setReplacing(true);
        setProblem(null);
        const reply = await send<SetupStatus>(
            'put',
            '/setup/requests/' + encodeURIComponent(reference),
            {},
            {},
            AbortSignal.timeout(10000),
        );
        const current = reply.ok && reply.body ? reply : await readRequest();
        setReplacing(false);
        if (current.status === 404) {
            onEnd();
        } else if (!current.ok || !current.body) {
            setDisconnected(true);
            setProblem('replaceUnconfirmed');
        } else if (current.body.reference !== reference || current.body.state === 'approved') {
            actions.current?.querySelector('button')?.focus();
            onChange(current.body);
        } else {
            setProblem(reply.status === 429 ? 'replaceLimited' : 'replaceFailed');
        }
    }

    return (
        <Page className="max-w-[530px] text-left">
            <Domain className="short:mb-2">{domain}</Domain>
            <div data-approval="">
                <Title className="text-pretty">{approved ? copy.approvalDone : copy.waiting}</Title>
                <div
                    role="status"
                    aria-atomic="true"
                    className={cn(
                        'mt-3 flex min-h-6 items-center gap-3 font-semibold short:mt-2',
                        !approved &&
                            "before:ml-0.5 before:size-2.5 before:flex-none before:rounded-full before:bg-amber before:content-['']",
                        !approved &&
                            !disconnected &&
                            'before:shadow-[0_0_0_5px] before:shadow-amber/20 motion-safe:before:animate-[approval-halo_2.4s_ease-in-out_infinite]',
                    )}
                >
                    {approved ? (
                        <>
                            <Icon name="approved" className="size-[22px] text-mint" />
                            <span className="sr-only">{copy.approvalDone}</span>
                            <code>{reference}</code>
                        </>
                    ) : (
                        <span className="max-xs:text-[15px]">
                            <time dateTime={expiresAt}>{fill(copy.linkExpires, { time: clock(expiresAt) })}</time>
                            <span className={cn(!disconnected && 'invisible')}> · {copy.reconnecting}</span>
                        </span>
                    )}
                </div>
            </div>
            <div ref={actions} className={approved ? 'invisible' : undefined} inert={approved}>
                <p
                    className="mt-5 mb-4 text-[18px] text-pretty text-sky max-md:text-[17px] short:my-3 shallow:my-2"
                    role="status"
                    aria-atomic="true"
                >
                    {original !== reference ? fill(copy.newReference, { code: reference }) : copy.intro}
                </p>
                <Commands domain={domain} request={request} />
                <Disclosure key={reference} label={fill(copy.replaceRequest, { code: reference })}>
                    <p className="text-sky">{copy.replaceHint}</p>
                    <Button
                        variant="outsideOutline"
                        className="mt-2.5"
                        disabled={approved || disconnected}
                        onClick={replace}
                    >
                        {copy.replaceAction}
                    </Button>
                    {problem && (
                        <Message className="mt-3" problem>
                            {copy[problem]}
                        </Message>
                    )}
                </Disclosure>
            </div>
        </Page>
    );
}

function Commands({ domain, request }: Pick<Props, 'domain' | 'request'>) {
    const { copy } = useLocale();
    const [failed, setFailed] = useState('');
    const [copied, setCopied] = useState('');
    const command = `ground setup:approve ${request.reference}`;
    const composePrefix = 'docker compose exec ground';
    const compose = `${composePrefix} ${command}`;
    const shareable = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    const time = new Date(request.expires_at).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short',
    });
    const message = fill(copy.approvalMessage, { domain, time, command, composePrefix });

    async function share() {
        setFailed('');
        setCopied('');
        try {
            if (shareable) {
                await navigator.share({ text: message });
            } else if (await copyText(message, null)) {
                setCopied(message);
            } else {
                setFailed(message);
            }
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(message);
        }
    }

    useEffect(() => {
        if (!copied) return;
        const timeout = window.setTimeout(() => setCopied(''), 2200);
        return () => window.clearTimeout(timeout);
    }, [copied]);

    return (
        <>
            <RaisedButton
                label={copied === message ? copy.requestCopied : shareable ? copy.shareRequest : copy.copyRequest}
                icon={copied === message ? 'check' : shareable ? 'share' : 'copy'}
                className="mt-0"
                pendingLabel={shareable ? copy.sharingRequest : copy.copyingRequest}
                onPress={share}
            />
            <span role="status" className="sr-only">
                {copied === message && copy.requestCopied}
            </span>
            {failed === message && (
                <Message className="mt-3" problem>
                    {copy.shareFailed}
                </Message>
            )}
            <p className="mt-5 text-pretty text-sky short:mt-4 shallow:mt-3">{copy.resume}</p>
            <p className="mt-7 mb-2.5 text-sky short:mt-5 shallow:mt-3">{copy.runCommand}</p>
            <CopyableCommand text={command} label={copy.command} copied={copied === command} onCopy={setCopied} />
            <Disclosure label={copy.compose}>
                <p className="mb-3 text-pretty text-sky">{copy.composeHint}</p>
                <CopyableCommand text={compose} label="Docker Compose" copied={copied === compose} onCopy={setCopied} />
            </Disclosure>
        </>
    );
}

export function Approved({ reference }: { reference: string }) {
    const { copy } = useLocale();
    const [before, after] = copy.codeApproved.split('{code}');

    return (
        <>
            <Icon name="approved" className="size-[22px] text-mint" />
            <span>
                {before}
                <code>{reference}</code>
                {after}
            </span>
        </>
    );
}
