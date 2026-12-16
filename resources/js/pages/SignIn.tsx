import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Entrance, EntranceName, entranceAction } from '@/components/outside/Entrance';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Recovery, type RecoveryNotice } from '@/components/outside/Recovery';
import { Domain } from '@/components/outside/Title';
import { Button } from '@/components/ui/Button';
import { Message } from '@/components/ui/Message';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { enterHome, prefersMotion } from '@/lib/motion';
import { getPasskey } from '@/lib/passkeys';
import type { RecoveryStatus, SharedProps } from '@/types';

interface Props extends SharedProps {
    ended: boolean;
    status?: RecoveryStatus | null;
}

export default function SignIn() {
    const { copy } = useLocale();
    const { community, app_url, ended, status } = usePage<Props>().props;
    const [problem, setProblem] = useState<'failed' | 'recoverFailed' | 'unconfirmed' | RecoveryNotice | null>(null);
    const outside = useRef<HTMLDivElement>(null);
    const name = community ?? '';
    const show = useRecoveryNavigation(status, setProblem);

    async function requestRecovery() {
        setProblem(null);
        const reply = await send<RecoveryStatus>('post', '/recover/requests');
        const current = reply.ok ? reply : await send<RecoveryStatus>('get', '/recover/request');
        if (current.ok && current.body) {
            show(current.body);
        } else {
            setProblem(current.status === 404 ? 'recoverFailed' : 'unconfirmed');
        }
    }

    async function signIn() {
        setProblem(null);
        const options = await send<Parameters<typeof getPasskey>[0]>('post', '/sign-in/options');
        const credential = options.body ? await getPasskey(options.body).catch(() => null) : null;
        const reply = credential ? await send('post', '/sign-in', credential) : null;
        if (!reply?.ok) {
            setProblem('failed');
            return;
        }
        await enterHome(outside.current);
    }

    return (
        <Outside scene={status ? 'steps' : 'return'} ref={outside}>
            <Head title={`${status ? copy.recoverTitle : name} · Ground`} />
            <div
                className={
                    status
                        ? 'grid w-full max-w-[824px] flex-none grid-cols-[minmax(0,1fr)_380px] items-center gap-16 pr-5 max-md:max-w-[380px] max-md:grid-cols-1 max-md:gap-8 max-md:pr-0'
                        : 'contents'
                }
            >
                <Entrance beside={!!status}>
                    <EntranceName beside={!!status}>{name}</EntranceName>
                    <Domain
                        className={cn(
                            'mx-auto mt-4 mb-2.5 w-fit max-w-full text-[19px] max-md:text-[16px]',
                            status && 'max-md:m-0 max-md:text-[15px]',
                        )}
                    >
                        {hostOf(app_url)}
                    </Domain>
                    {!status && (
                        <div data-sign-in="" className="contents">
                            <RaisedButton
                                label={copy.enter}
                                icon="key"
                                describedBy={problem === 'failed' ? 'sign-in-error' : undefined}
                                className={entranceAction}
                                onPress={signIn}
                            />
                            {problem && (
                                <Message
                                    problem={problem !== 'recoverEnded'}
                                    id="sign-in-error"
                                    className={cn(entranceAction, 'mt-5')}
                                >
                                    {copy[problem]}
                                </Message>
                            )}
                            {ended && !problem && (
                                <Message className={cn(entranceAction, 'mt-5')}>{copy.ended}</Message>
                            )}
                            <Button
                                variant="outside"
                                id="lost-keys"
                                aria-describedby={problem && problem !== 'failed' ? 'sign-in-error' : undefined}
                                className="mx-auto mt-5 flex w-fit"
                                onClick={requestRecovery}
                            >
                                {copy.lostKeys}
                            </Button>
                        </div>
                    )}
                </Entrance>
                {status && (
                    <Recovery
                        key={status.reference}
                        status={status}
                        show={show}
                        enter={() => enterHome(outside.current)}
                    />
                )}
            </div>
        </Outside>
    );
}

function useRecoveryNavigation(status: Props['status'], setNotice: (notice: RecoveryNotice | null) => void) {
    const previous = useRef<DOMRect[] | null>(null);
    useLayoutEffect(() => {
        const before = previous.current;
        if (!before) return;
        previous.current = null;
        const main = document.querySelector('main')!;
        main.scrollTop = 0;
        main.querySelector<HTMLElement>(status ? '[data-recovery]' : '#lost-keys')?.focus({ preventScroll: true });
        if (!prefersMotion()) return;

        const easing = 'cubic-bezier(.2,.74,.28,1)';
        const backwards = !status;
        communityParts().forEach((part, index) => {
            const from = before[index];
            const to = part.getBoundingClientRect();
            const x = from.x - to.x + (from.width - to.width) / 2;
            const y = from.y - to.y + (from.height - to.height) / 2;
            const scale = from.height / to.height;
            const frame = (dx: number, dy: number, size: number) => ({
                transform: `translate(${dx}px,${dy}px) scale(${size})`,
            });
            const frames = [frame(x, y, scale)];
            if (window.innerWidth < 821 && y !== 0) {
                const horizontal = part.tagName === 'svg' ? 0 : 0.74;
                const fraction = backwards ? 0.6 : 0.4;
                frames.push(
                    frame(x * (backwards ? 1 - horizontal : horizontal), y * fraction, 1 + (scale - 1) * fraction),
                );
            }
            frames.push(frame(0, 0, 1));
            part.animate(frames, { duration: 320, easing });
        });
        main.querySelectorAll(backwards ? '[data-sign-in] > *' : '[data-recovery]').forEach((element) =>
            element.animate(
                [
                    { opacity: 0, transform: backwards ? 'translateY(-12px)' : 'translateY(16px)' },
                    { opacity: 1, transform: 'none' },
                ],
                { duration: 235, delay: status?.state === 'approved' ? 0 : 116, fill: 'backwards', easing },
            ),
        );
    }, [status]);

    return useCallback(
        (next: RecoveryStatus | null, notice?: RecoveryNotice) => {
            setNotice(notice ?? null);
            previous.current = Array.from(communityParts(), (part) => part.getBoundingClientRect());
            router.replace({
                url: next ? '/recover' : '/sign-in',
                preserveState: true,
                props: (props) => ({ ...props, status: next, ended: false }),
            });
        },
        [setNotice],
    );
}

function communityParts() {
    return document.querySelectorAll(
        '[data-entrance] > div:first-child svg, [data-entrance] > h1, [data-entrance] > p',
    );
}
