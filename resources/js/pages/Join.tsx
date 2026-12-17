import { Head, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Entrance, EntranceName, entranceAction } from '@/components/outside/Entrance';
import { PasskeyStep, type RegistrationProblem } from '@/components/outside/PasskeyStep';
import { PersonQuestion } from '@/components/outside/Question';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Standstill } from '@/components/outside/Standstill';
import { Domain } from '@/components/outside/Title';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf, isEmail } from '@/lib/address';
import { send } from '@/lib/api';
import { enterHome, move, type Direction } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import { useKeepFocusedFieldVisible } from '@/lib/viewport';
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

    async function settleUnconfirmed(): Promise<RegistrationProblem | null> {
        const after = await send('get', '/invite/status', undefined, invite);
        if (after.ok) {
            return 'cancelled';
        }
        if (after.status === NOT_FOUND) {
            window.location.assign('/sign-in');
        } else {
            setLink('unconfirmed');
        }
        return null;
    }

    async function register(): Promise<RegistrationProblem | null> {
        const options = await send<PasskeyOptions>('post', '/invite/passkey-options', { name: person, email }, invite);
        if (options.status === NOT_FOUND) {
            setLink('gone');
            return null;
        }
        if (options.status === EMAIL_IN_USE) {
            sendBack({ taken: details.email });
            return null;
        }
        if (options.status === INVALID && options.body && 'errors' in options.body) {
            sendBack({
                person: options.body.errors.name ? details.person : undefined,
                email: options.body.errors.email ? details.email : undefined,
            });
            return null;
        }
        if (!options.body || !('publicKey' in options.body)) {
            return 'cancelled';
        }
        const credential = await createPasskey(options.body).catch(() => null);
        if (!credential) {
            return 'cancelled';
        }
        const reply = await send('post', '/invite', credential, invite);
        if (reply.ok) {
            await enterHome(outside.current);
            return null;
        }
        if (reply.status === NOT_FOUND) {
            setLink('gone');
            return null;
        }
        if (reply.status === EMAIL_IN_USE) {
            sendBack({ taken: details.email });
            return null;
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
                {message && <Standstill title={message} leadsHome={link === 'unconfirmed'} />}
            </Outside>
        );
    }

    return (
        <Outside
            scene={step === 'invitation' ? 'return' : 'steps'}
            sunk={step === 'person' ? 1 : step === 'passkey' ? 3 : 0}
            ref={outside}
        >
            <Head title={`${name} · Ground`} />
            {step === 'invitation' && (
                <Entrance compact>
                    <p className="mb-0.5 text-[clamp(21px,2vw,28px)] tracking-[-0.02em] text-white">
                        {copy.invitation}
                    </p>
                    <EntranceName>{name}</EntranceName>
                    <Domain className="mt-4 mb-2.5 text-[19px] max-md:text-[16px]">{hostOf(app_url)}</Domain>
                    <RaisedButton
                        label={copy.start}
                        icon="back"
                        trailing
                        pendingLabel={copy.start}
                        className={entranceAction}
                        onPress={() => go('person', 'forward')}
                    />
                </Entrance>
            )}
            {step === 'person' && (
                <PersonQuestion
                    number={1}
                    total={2}
                    context={fill(copy.joining, { community: name })}
                    person={details.person}
                    email={details.email}
                    personError={personError}
                    emailError={emailError}
                    onPerson={(value) => setDetails({ ...details, person: value })}
                    onEmail={(value) => setDetails({ ...details, email: value })}
                    onNext={advance}
                    onBack={() => go('invitation', 'back')}
                />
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
