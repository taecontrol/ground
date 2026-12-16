import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Email } from '@/components/ui/Email';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { createPasskey } from '@/lib/passkeys';
import type { RecoveryStatus } from '@/types';
import { RaisedButton } from './RaisedButton';

export type RecoveryNotice = 'recoverEnded' | 'recoverUnconfirmed';

interface Props {
    status: RecoveryStatus;
    show: (next: RecoveryStatus | null, notice?: RecoveryNotice) => void;
    enter: () => Promise<void>;
}

const POLL_MS = 2000;
type Problem = 'failure' | 'unconfirmed' | 'cancelled' | 'recoverRefused' | 'recoverUnconfirmed';

export function Recovery({ status, show, enter }: Props) {
    const { copy } = useLocale();
    const [problem, setProblem] = useState<Problem | null>(null);
    const [busy, setBusy] = useState(false);
    const { reference } = status;
    const waiting = status.state === 'waiting';

    useEffect(() => {
        if (busy || !waiting) return;
        let stopped = false;
        let timer = window.setTimeout(check, POLL_MS);
        async function check() {
            const reply = await send<RecoveryStatus>('get', '/recover/request');
            if (stopped) return;
            if (reply.status === 404) {
                show(null, 'recoverEnded');
            } else if (
                reply.ok &&
                reply.body &&
                (reply.body.reference !== reference || reply.body.state === 'approved')
            ) {
                show(reply.body);
            } else {
                timer = window.setTimeout(check, POLL_MS);
            }
        }
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [busy, waiting, reference, show]);

    async function reconcile(failure: Problem, notice?: RecoveryNotice) {
        const current = await send<RecoveryStatus>('get', '/recover/request');
        if (current.status === 404) {
            show(null, notice);
        } else if (!current.ok || !current.body) {
            setProblem(failure === 'recoverRefused' ? 'recoverUnconfirmed' : 'unconfirmed');
        } else if (current.body.reference !== reference || current.body.state !== status.state) {
            show(current.body);
        } else {
            setProblem(failure);
        }
    }

    async function cancel() {
        setBusy(true);
        setProblem(null);
        const reply = await send<RecoveryStatus>('delete', '/recover/requests/' + encodeURIComponent(reference));
        if (reply.ok || reply.status === 404) {
            show(reply.body && reply.ok ? reply.body : null);
        } else {
            await reconcile('failure');
        }
        setBusy(false);
    }

    async function create() {
        setProblem(null);
        setBusy(true);
        try {
            const options = await send<Parameters<typeof createPasskey>[0]>(
                'post',
                '/recover/passkey-options',
                undefined,
                { 'X-Ground-Reference': reference },
            );
            if (!options.ok || !options.body) {
                await reconcile('failure', 'recoverEnded');
                return;
            }
            const credential = await createPasskey(options.body).catch(() => null);
            if (!credential) {
                setProblem('cancelled');
                return;
            }
            const result = await send('post', '/recover', credential);
            if (result.ok) {
                await enter();
            } else {
                await reconcile('recoverRefused', result.status === 0 ? 'recoverUnconfirmed' : 'recoverEnded');
            }
        } finally {
            setBusy(false);
        }
    }

    return (
        <section
            data-recovery=""
            className="min-w-0 text-left outline-none max-md:min-h-[390px] md:min-h-[418px]"
            tabIndex={-1}
            aria-labelledby="status action-title"
        >
            <div
                id="status"
                className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-sky/35 pb-4 text-[15px] font-semibold"
            >
                <span className="text-sky">
                    {copy.step} {fill(copy.count, { n: waiting ? '1' : '2', total: '2' })}
                </span>
                <span role="status" className="flex items-center gap-2">
                    {waiting ? (
                        <span className="size-2.5 rounded-full bg-amber" />
                    ) : (
                        <Icon name="approved" className="size-5 text-mint" />
                    )}
                    {waiting ? copy.waiting : fill(copy.approved, { code: reference })}
                </span>
            </div>
            {status.state === 'waiting' ? (
                <Waiting reference={reference} />
            ) : (
                <>
                    <h2
                        id="action-title"
                        className="text-[46px] leading-[1.09] font-bold tracking-[-0.035em] wrap-anywhere max-md:text-[40px]"
                    >
                        {status.name}
                    </h2>
                    <Email address={status.email} className="mt-1 block text-[19px] wrap-anywhere text-sky" />
                    <p id="effect" className="mt-5 text-[17px] leading-[1.45] text-white">
                        {copy.recoverReplaceNote}
                    </p>
                    <RaisedButton
                        label={copy.recoverCreateKey}
                        icon="key"
                        onPress={create}
                        describedBy="effect"
                        className="mt-5"
                        disabled={busy}
                    />
                </>
            )}
            {problem && (
                <Message problem className="mt-4">
                    {copy[problem]}
                </Message>
            )}
            <Button variant="outside" onClick={cancel} disabled={busy} className="mt-4 -ml-[12px] px-[12px]">
                <Icon name="back" className="size-[18px]" />
                {copy.cancel}
            </Button>
        </section>
    );
}

function Waiting({ reference }: { reference: string }) {
    const { copy } = useLocale();
    const [feedback, setFeedback] = useState<'manual' | 'copied' | null>(null);
    const line = useRef<HTMLElement>(null);
    async function share() {
        const copied = await copyText(reference, line.current).catch(() => false);
        setFeedback(copied ? 'copied' : 'manual');
    }

    return (
        <>
            <h2
                id="action-title"
                className="text-[36px] leading-[1.09] font-bold tracking-[-0.035em] text-balance max-md:text-[31px]"
            >
                {copy.recoverGive}
            </h2>
            <div className="mt-5 flex items-center justify-between gap-2 rounded-field bg-deep py-2.5 pr-2.5 pl-5 max-xs:pl-3">
                <code
                    ref={line}
                    className="text-[clamp(23px,8vw,37px)] tracking-[0.035em] select-all max-md:text-[clamp(21px,8vw,32px)]"
                >
                    {reference}
                </code>
                <Button
                    variant="outline"
                    className="min-w-27 gap-2 border-0 px-3 text-field max-xs:min-w-24"
                    onClick={share}
                >
                    <Icon name={feedback === 'copied' ? 'check' : 'copy'} className="size-[18px]" />
                    <span aria-live="polite">{feedback === 'copied' ? copy.copied : copy.copy}</span>
                </Button>
            </div>
            {feedback === 'manual' && (
                <p role="status" className="mt-2 text-[15px] text-amber">
                    {copy.recoverManual}
                </p>
            )}
            <p className="mt-5 leading-[1.45] text-sky">{copy.recoverOperator}</p>
            <p className="mt-3 font-medium text-white">{copy.recoverStay}</p>
        </>
    );
}
