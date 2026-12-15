import { Head, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Stack } from '@/components/Drawings';
import { PrimaryButton } from '@/components/PrimaryButton';
import { BackLink, PasskeyStep, Position, useKeepFocusedFieldVisible } from '@/components/Steps';
import { TextField } from '@/components/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf, isEmail } from '@/lib/address';
import { send } from '@/lib/api';
import { enterHome, move, type Direction } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import type { SharedProps } from '@/types';

type Step = 'invitation' | 'person' | 'passkey';

type Link = 'checking' | 'live' | 'gone' | 'unreachable' | 'unconfirmed';

type PasskeyOptions = Parameters<typeof createPasskey>[0] | { errors: Partial<Record<'name' | 'email', string[]>> };

interface Refused {
    person?: string;
    email?: string;
    taken?: string;
}

const NOT_FOUND = 404;
const EMAIL_IN_USE = 409;
const INVALID = 422;

export default function Join() {
    const { community, app_url } = usePage<SharedProps>().props;
    const { copy } = useLocale();
    const [step, setStep] = useState<Step>('invitation');
    const [link, setLink] = useState<Link>('checking');
    const [invite] = useState(() => ({
        'X-Ground-Invite': typeof window === 'undefined' ? '' : window.location.hash.slice(1),
    }));
    const [details, setDetails] = useState({ person: '', email: '' });
    const [checked, setChecked] = useState(false);
    const [refused, setRefused] = useState<Refused>({});
    const outside = useRef<HTMLDivElement>(null);
    const name = community ?? '';
    const gone = link === 'gone';
    const person = details.person.trim();
    const email = details.email.trim();

    const go = (next: Step, direction: Direction) =>
        move(() => {
            setStep(next);
            setChecked(false);
        }, direction);

    useEffect(() => {
        const main = outside.current?.querySelector('main');
        const target =
            main?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
            main?.querySelector<HTMLElement>('input') ??
            main;
        if (step !== 'invitation' || gone) {
            target?.focus({ preventScroll: true });
        }
    }, [step, gone]);

    useEffect(() => {
        void send('get', '/invite/status', undefined, invite).then((reply) =>
            setLink(reply.ok ? 'live' : reply.status === NOT_FOUND ? 'gone' : 'unreachable'),
        );
    }, [invite]);

    useEffect(() => {
        const reopen = () => window.location.reload();
        window.addEventListener('hashchange', reopen);
        return () => window.removeEventListener('hashchange', reopen);
    }, []);

    useKeepFocusedFieldVisible();

    const personRefused = refused.person === details.person;
    const emailTaken = refused.taken === details.email;
    const emailRefused = refused.email === details.email;
    const personError = personRefused || (checked && !person) ? copy.personError : null;
    const emailError = emailTaken ? copy.taken : emailRefused || (checked && !isEmail(email)) ? copy.emailError : null;

    function advance() {
        if (!person || !isEmail(email) || personRefused || emailTaken || emailRefused) {
            setChecked(true);
            window.requestAnimationFrame(() =>
                outside.current?.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus(),
            );
            return;
        }
        go('passkey', 'forward');
    }

    function sendBack(reason: Refused) {
        setRefused(reason);
        go('person', 'back');
    }

    async function settleUnconfirmed(): Promise<boolean> {
        const after = await send('get', '/invite/status', undefined, invite);
        if (after.ok) {
            return false;
        }
        if (after.status === NOT_FOUND) {
            window.location.assign('/sign-in');
        } else {
            setLink('unconfirmed');
        }
        return true;
    }

    async function register(): Promise<boolean> {
        const options = await send<PasskeyOptions>('post', '/invite/passkey-options', { name: person, email }, invite);
        if (options.status === NOT_FOUND) {
            setLink('gone');
            return true;
        }
        if (options.status === EMAIL_IN_USE) {
            sendBack({ taken: details.email });
            return true;
        }
        if (options.status === INVALID && options.body && 'errors' in options.body) {
            sendBack({
                person: options.body.errors.name ? details.person : undefined,
                email: options.body.errors.email ? details.email : undefined,
            });
            return true;
        }
        if (!options.body || !('publicKey' in options.body)) {
            return false;
        }
        const credential = await createPasskey(options.body).catch(() => null);
        if (!credential) {
            return false;
        }
        const reply = await send('post', '/invite', credential, invite);
        if (reply.ok) {
            await enterHome(outside.current);
            return true;
        }
        if (reply.status === NOT_FOUND) {
            setLink('gone');
            return true;
        }
        if (reply.status === EMAIL_IN_USE) {
            sendBack({ taken: details.email });
            return true;
        }
        return settleUnconfirmed();
    }

    if (link !== 'live') {
        const message = {
            checking: null,
            gone: copy.invalidLink,
            unreachable: copy.failure,
            unconfirmed: copy.joinUnconfirmed,
        }[link];

        return (
            <Outside scene="steps" ref={outside}>
                <Head title={`${message ?? name} · Ground`} />
                {message && (
                    <section className="failure">
                        <h1>{message}</h1>
                        {link === 'unconfirmed' && (
                            <a className="primary" href="/">
                                {copy.goHome}
                            </a>
                        )}
                    </section>
                )}
            </Outside>
        );
    }

    return (
        <Outside scene={step === 'invitation' ? 'return' : 'steps'} ref={outside}>
            <Head title={`${name} · Ground`} />
            {step === 'invitation' && (
                <section className="sign-in invitation">
                    <div className="drawing">
                        <Stack />
                    </div>
                    <p className="invite-intro">{copy.invitation}</p>
                    <h1 className={name.length > 14 ? 'multi' : undefined}>{name}</h1>
                    <p className="domain">{hostOf(app_url)}</p>
                    <PrimaryButton
                        label={copy.start}
                        icon="back"
                        trailing
                        pendingLabel={copy.start}
                        onPress={() => go('person', 'forward')}
                    />
                </section>
            )}
            {step === 'person' && (
                <section className="question step-1">
                    <Position number={1} total={2} />
                    <p className="context">{fill(copy.joining, { community: name })}</p>
                    <h1>{copy.who}</h1>
                    <TextField
                        name="person"
                        label={copy.person}
                        autoComplete="name"
                        maxLength={120}
                        value={details.person}
                        error={personError}
                        onChange={(value) => setDetails({ ...details, person: value })}
                        onSubmit={advance}
                    />
                    <TextField
                        name="email"
                        type="email"
                        label={copy.email}
                        autoComplete="email"
                        maxLength={254}
                        value={details.email}
                        error={emailError}
                        help={copy.help}
                        onChange={(value) => setDetails({ ...details, email: value })}
                        onSubmit={advance}
                    />
                    <PrimaryButton label={copy.next} icon="back" trailing onPress={advance} />
                    <BackLink onPress={() => go('invitation', 'back')} />
                </section>
            )}
            {step === 'passkey' && (
                <PasskeyStep
                    number={2}
                    total={2}
                    name={person}
                    email={email}
                    register={register}
                    back={() => go('person', 'back')}
                />
            )}
        </Outside>
    );
}
