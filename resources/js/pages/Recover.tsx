import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApprovalWait, Approved } from '@/components/outside/ApprovalWait';
import { Entrance, EntranceName, entranceAction } from '@/components/outside/Entrance';
import { OutsideLink } from '@/components/outside/OutsideLink';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Standstill } from '@/components/outside/Standstill';
import { Domain, Title } from '@/components/outside/Title';
import { Email } from '@/components/ui/Email';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Page } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { enterHome, move, prefersMotion, type Direction } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import type { RecoveryStatus, SharedProps } from '@/types';

type Step = 'intro' | 'waiting' | 'passkey' | 'unconfirmed';

interface Props extends SharedProps {
    status: RecoveryStatus | null;
}

interface ApprovedPerson {
    name: string;
    email: string;
}

const POLL_MILLISECONDS = 2000;
const APPROVED_MILLISECONDS = 650;
const NOT_FOUND = 404;
const REFUSED = 422;
const SUNK: Record<Step, 0 | 1 | 2 | 3> = { intro: 0, waiting: 1, passkey: 3, unconfirmed: 0 };

export default function Recover() {
    const { status, community, app_url } = usePage<Props>().props;
    const { copy } = useLocale();
    const [step, setStep] = useState<Step>(firstStep(status));
    const [reference, setReference] = useState(status?.reference ?? '');
    const [approved, setApproved] = useState(status?.state === 'approved');
    const [account, setAccount] = useState<ApprovedPerson | null>(
        status?.state === 'approved' ? { name: status.name, email: status.email } : null,
    );
    const [unstarted, setUnstarted] = useState(false);
    const [problem, setProblem] = useState<'cancelled' | 'refused' | null>(null);
    const outside = useRef<HTMLDivElement>(null);
    const name = community ?? '';

    const go = useCallback((next: Step, direction?: Direction) => {
        move(() => {
            setStep(next);
            setProblem(null);
        }, direction);
    }, []);

    useEffect(() => {
        if (step !== 'intro') {
            outside.current?.querySelector('main')?.focus({ preventScroll: true });
        }
    }, [step]);

    useEffect(() => {
        if (step !== 'waiting' || !reference || approved) {
            return;
        }
        const timer = window.setInterval(async () => {
            const reply = await send<RecoveryStatus>('get', '/recover/request');
            if (reply.status === NOT_FOUND) {
                startOver();
            } else if (reply.body) {
                setReference(reply.body.reference);
                if (reply.body.state === 'approved') {
                    setAccount({ name: reply.body.name, email: reply.body.email });
                    setApproved(true);
                }
            }
        }, POLL_MILLISECONDS);
        return () => window.clearInterval(timer);
    }, [step, reference, approved]);

    useEffect(() => {
        if (step !== 'waiting' || !approved) {
            return;
        }
        if (!prefersMotion()) {
            go('passkey');
            return;
        }
        const timer = window.setTimeout(() => go('passkey', 'forward'), APPROVED_MILLISECONDS);
        return () => window.clearTimeout(timer);
    }, [step, approved, go]);

    async function requestRecovery() {
        setUnstarted(false);
        const reply = await send<RecoveryStatus>('post', '/recover/requests');
        if (!reply.ok || !reply.body) {
            setUnstarted(true);
            return;
        }
        setReference(reply.body.reference);
        if (reply.body.state === 'approved') {
            setAccount({ name: reply.body.name, email: reply.body.email });
            setApproved(true);
            go('passkey', 'forward');
        } else {
            setApproved(false);
            go('waiting', 'forward');
        }
    }

    async function settleUnconfirmed() {
        const after = await send<RecoveryStatus>('get', '/recover/request');
        if (after.ok) {
            setProblem('refused');
        } else {
            setStep('unconfirmed');
        }
    }

    async function create() {
        setProblem(null);
        const options = await send<Parameters<typeof createPasskey>[0]>('post', '/recover/passkey-options');
        if (options.status === NOT_FOUND) {
            startOver();
            return;
        }
        const credential = options.ok && options.body ? await createPasskey(options.body).catch(() => null) : null;
        if (!credential) {
            setProblem('cancelled');
            return;
        }
        const reply = await send('post', '/recover', credential);
        if (reply.ok) {
            await enterHome(outside.current);
        } else if (reply.status === NOT_FOUND) {
            startOver();
        } else if (reply.status === REFUSED) {
            setProblem('refused');
        } else {
            await settleUnconfirmed();
        }
    }

    if (step === 'unconfirmed') {
        return (
            <Outside scene="steps" ref={outside}>
                <Head title={`${copy.recoverTitle} · Ground`} />
                <Standstill title={copy.recoverUnconfirmed} leadsHome />
            </Outside>
        );
    }

    return (
        <Outside scene={step === 'passkey' ? 'return' : 'steps'} sunk={SUNK[step]} ref={outside}>
            <Head title={`${copy.recoverTitle} · Ground`} />
            {step === 'intro' && (
                <Page className="max-w-[490px]">
                    <Domain>{hostOf(app_url)}</Domain>
                    <Title>{copy.recoverTitle}</Title>
                    <p
                        className={cn(
                            'mx-auto mt-5 max-w-[450px] text-[18px] text-balance text-sky',
                            'max-md:mt-4 max-md:text-[17px] max-md:tracking-[0.01em]',
                        )}
                    >
                        {copy.recoverIntro}
                    </p>
                    <RaisedButton
                        label={copy.recoverRequest}
                        icon="back"
                        trailing
                        describedBy={unstarted ? 'recover-start-error' : undefined}
                        pendingLabel={copy.recoverRequest}
                        className={cn(entranceAction, 'mt-8')}
                        onPress={requestRecovery}
                    />
                    {unstarted && (
                        <Message problem id="recover-start-error" className={cn(entranceAction, 'mt-5')}>
                            {copy.recoverFailed}
                        </Message>
                    )}
                    <OutsideLink href="/sign-in" icon="back" className="mt-4">
                        {copy.recoverBackToSignIn}
                    </OutsideLink>
                </Page>
            )}
            {step === 'waiting' && (
                <ApprovalWait
                    domain={hostOf(app_url)}
                    title={copy.recoverOperator}
                    intro={copy.recoverCommandIntro}
                    reference={reference}
                    command={`ground recovery:approve EMAIL ${reference}`}
                    approved={approved}
                />
            )}
            {step === 'passkey' && account && (
                <Entrance>
                    <div className="mb-3 flex items-center justify-center gap-[7px] text-[17px] font-bold text-white">
                        <Approved reference={reference} />
                    </div>
                    <EntranceName person>{account.name}</EntranceName>
                    <p
                        className={cn(
                            'mt-3 flex flex-wrap justify-center gap-x-[18px] gap-y-1 text-[18px] text-sky',
                            'max-md:flex-col max-md:items-center max-md:text-[16px]',
                        )}
                    >
                        <Email address={account.email} className={detail} />
                        <span className={detail}>
                            <Icon name="community" />
                            {name}
                        </span>
                    </p>
                    <Domain className="mt-1.5 mb-2.5 max-md:text-[16px]">{hostOf(app_url)}</Domain>
                    <p className="mx-auto mt-3 max-w-[440px] text-[17px] text-balance text-sky max-md:text-[16px]">
                        {copy.recoverReplaceNote}
                    </p>
                    <RaisedButton
                        label={copy.recoverCreateKey}
                        icon="key"
                        describedBy={problem ? 'recover-error' : undefined}
                        className={entranceAction}
                        onPress={create}
                    />
                    {problem && (
                        <Message problem id="recover-error" className={cn(entranceAction, 'mt-5')}>
                            {problem === 'cancelled' ? copy.cancelled : copy.recoverRefused}
                        </Message>
                    )}
                </Entrance>
            )}
        </Outside>
    );
}

function startOver() {
    router.visit('/recover', { replace: true, preserveState: false });
}

function firstStep(status: RecoveryStatus | null): Step {
    if (!status) {
        return 'intro';
    }
    return status.state === 'approved' ? 'passkey' : 'waiting';
}

const detail = 'inline-flex max-w-full items-center gap-[7px] wrap-anywhere';
