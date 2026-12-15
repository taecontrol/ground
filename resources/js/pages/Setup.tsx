import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Brand, Logo } from '@/components/Brand';
import { Icon } from '@/components/Icon';
import { Message } from '@/components/Message';
import { PrimaryButton } from '@/components/PrimaryButton';
import { TextField } from '@/components/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { enterHome, prefersMotion, reopen } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import type { SetupStatus, SharedProps } from '@/types';

type Step = 'opening' | 'waiting' | 'community' | 'person' | 'passkey';
type Direction = 'forward' | 'back';

interface Props extends SharedProps {
    status: SetupStatus | null;
}

type PasskeyOptions =
    | Parameters<typeof createPasskey>[0]
    | { errors: Partial<Record<'community' | 'name' | 'email', string[]>> };

interface Details {
    community: string;
    person: string;
    email: string;
}

interface Flight {
    sheet: DOMRect;
    word: DOMRect;
    type: Keyframe;
}

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const POLL_MILLISECONDS = 2000;
const APPROVED_MILLISECONDS = 650;

export default function Setup() {
    const { status, app_url } = usePage<Props>().props;
    const { copy } = useLocale();
    const [step, setStep] = useState<Step>(firstStep(status));
    const [reference, setReference] = useState(status?.reference ?? '');
    const [approved, setApproved] = useState(status?.state === 'approved');
    const [details, setDetails] = useState<Details>({ community: '', person: '', email: '' });
    const [checked, setChecked] = useState<Set<keyof Details>>(new Set());
    const [rejected, setRejected] = useState<Partial<Details>>({});
    const [leaving, setLeaving] = useState(false);
    const [unstarted, setUnstarted] = useState(false);
    const outside = useRef<HTMLDivElement>(null);
    const brand = useRef<HTMLDivElement>(null);
    const flight = useRef<Flight | null>(null);

    const go = useCallback((next: Step, direction?: Direction) => {
        const update = () => {
            setStep(next);
            setChecked(new Set());
        };
        if (direction && prefersMotion() && document.startViewTransition) {
            document.documentElement.dataset.move = direction;
            const transition = document.startViewTransition(() => flushSync(update));
            void transition.finished.finally(() => delete document.documentElement.dataset.move);
        } else {
            update();
        }
    }, []);

    useEffect(() => {
        const main = outside.current?.querySelector('main');
        const target =
            main?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
            main?.querySelector<HTMLElement>('input') ??
            main;
        if (step !== 'opening' && step !== 'waiting') {
            target?.focus({ preventScroll: true });
        }
    }, [step]);

    useKeepFocusedFieldVisible();

    async function start() {
        setUnstarted(false);
        const opening = outside.current?.querySelector<HTMLElement>('.opening');
        const moving = opening !== null && opening !== undefined && prefersMotion();
        setLeaving(moving);
        const exits = moving
            ? [...opening.querySelectorAll<HTMLElement>('p, button')].map((element) =>
                  element.animate([{ opacity: 1 }, { opacity: 0 }], {
                      duration: 140,
                      fill: 'both',
                      easing: 'ease-out',
                  }),
              )
            : [];
        const [reply] = await Promise.all([
            send<SetupStatus>('post', '/setup/requests'),
            exits[0]?.finished.catch(() => undefined),
        ]);
        if (!reply.ok || !reply.body) {
            exits.forEach((exit) => exit.cancel());
            setLeaving(false);
            setUnstarted(true);
            return;
        }
        setReference(reply.body.reference);
        setApproved(reply.body.state === 'approved');
        if (!moving) {
            setStep('waiting');
            return;
        }
        const title = opening.querySelector('h1');
        if (title) {
            const [sheet, word] = [...title.children].map((element) => element.getBoundingClientRect());
            const type = getComputedStyle(title);
            flight.current = {
                sheet,
                word,
                type: { fontSize: type.fontSize, fontWeight: type.fontWeight, letterSpacing: type.letterSpacing },
            };
        }
        setStep('waiting');
    }

    useLayoutEffect(() => {
        if (step !== 'waiting' || !flight.current || !brand.current) {
            return;
        }
        fly(flight.current, brand.current);
        flight.current = null;
        outside.current?.querySelector('.waiting')?.animate(
            [
                { opacity: 0, translate: '0 16px' },
                { opacity: 1, translate: '0 0' },
            ],
            {
                duration: 340,
                delay: 285,
                easing: 'cubic-bezier(.2,.7,.25,1)',
                fill: 'backwards',
            },
        );
    }, [step]);

    useEffect(() => {
        if (step !== 'waiting' || !reference || approved) {
            return;
        }
        const timer = window.setInterval(async () => {
            const reply = await send<SetupStatus>('get', '/setup/request');
            if (reply.status === 404) {
                startOver();
            } else if (reply.body?.state === 'approved') {
                setApproved(true);
            }
        }, POLL_MILLISECONDS);
        return () => window.clearInterval(timer);
    }, [step, reference, approved]);

    useEffect(() => {
        if (step !== 'waiting' || !approved) {
            return;
        }
        if (!prefersMotion()) {
            go('community');
            return;
        }
        const timer = window.setTimeout(() => go('community', 'forward'), APPROVED_MILLISECONDS);
        return () => window.clearTimeout(timer);
    }, [step, approved, go]);

    const problems = problemsOf(details, rejected);
    const errorOf = (field: keyof Details): string | null => {
        const refused = rejected[field] !== undefined && rejected[field] === details[field];
        if (!refused && (!checked.has(field) || !problems.has(field))) {
            return null;
        }
        return { community: copy.communityError, person: copy.personError, email: copy.emailError }[field];
    };
    const change = (field: keyof Details) => (value: string) => setDetails({ ...details, [field]: value });
    const advance = (fields: (keyof Details)[], next: Step) => {
        if (fields.some((field) => problems.has(field))) {
            setChecked(new Set(fields));
            window.requestAnimationFrame(() =>
                outside.current?.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus(),
            );
            return;
        }
        go(next, 'forward');
    };

    function refuse(errors: Partial<Record<'community' | 'name' | 'email', string[]>>) {
        const fields = (['community', 'person', 'email'] as const).filter(
            (field) => errors[field === 'person' ? 'name' : field],
        );
        setRejected(Object.fromEntries(fields.map((field) => [field, details[field]])));
        go(fields.includes('community') ? 'community' : 'person', 'back');
    }

    async function register(): Promise<boolean> {
        const options = await send<PasskeyOptions>('post', '/setup/passkey-options', {
            community: details.community.trim(),
            name: details.person.trim(),
            email: details.email.trim(),
        });
        if (options.status === 404) {
            startOver();
            return true;
        }
        if (options.status === 422 && options.body && 'errors' in options.body) {
            refuse(options.body.errors);
            return true;
        }
        if (!options.body || !('publicKey' in options.body)) {
            return false;
        }
        const credential = await createPasskey(options.body).catch(() => null);
        if (!credential) {
            return false;
        }
        const reply = await send('post', '/setup', credential);
        if (reply.status === 422) {
            return false;
        }
        if (!reply.ok) {
            reopen();
            return true;
        }
        await enterHome(outside.current);
        return true;
    }

    const community = details.community.trim();
    const scene = step === 'opening' && !leaving ? 'start' : 'steps';

    return (
        <Outside scene={scene} ref={outside} brand={step === 'opening' ? null : <Brand ref={brand} />}>
            <Head title={step === 'opening' ? 'Ground' : `${headingOf(step, copy)} · Ground`} />
            {step === 'opening' && (
                <section className="opening">
                    <h1>
                        <Logo />
                    </h1>
                    <p>{copy.description}</p>
                    <PrimaryButton
                        label={copy.start}
                        icon="back"
                        trailing
                        describedBy={unstarted ? 'start-error' : undefined}
                        pendingLabel={copy.start}
                        onPress={start}
                    />
                    {unstarted && (
                        <Message problem id="start-error">
                            {copy.startFailed}
                        </Message>
                    )}
                </section>
            )}
            {step === 'waiting' && <Waiting domain={hostOf(app_url)} reference={reference} approved={approved} />}
            {step === 'community' && (
                <section className="question step-1">
                    <Position number={1} />
                    <div className="approval">
                        <Approved reference={reference} />
                    </div>
                    <h1 id="community-heading">
                        <label htmlFor="community">{copy.naming}</label>
                    </h1>
                    <TextField
                        name="community"
                        autoComplete="organization"
                        maxLength={80}
                        labelledBy="community-heading"
                        value={details.community}
                        error={errorOf('community')}
                        onChange={change('community')}
                        onSubmit={() => advance(['community'], 'person')}
                    />
                    <PrimaryButton
                        label={copy.next}
                        icon="back"
                        trailing
                        onPress={() => advance(['community'], 'person')}
                    />
                </section>
            )}
            {step === 'person' && (
                <section className="question step-2">
                    <Position number={2} />
                    <p className="context">{fill(copy.admin, { community })}</p>
                    <h1>{copy.who}</h1>
                    <TextField
                        name="person"
                        label={copy.person}
                        autoComplete="name"
                        maxLength={120}
                        value={details.person}
                        error={errorOf('person')}
                        onChange={change('person')}
                        onSubmit={() => advance(['person', 'email'], 'passkey')}
                    />
                    <TextField
                        name="email"
                        type="email"
                        label={copy.email}
                        autoComplete="email"
                        maxLength={254}
                        value={details.email}
                        error={errorOf('email')}
                        help={copy.help}
                        onChange={change('email')}
                        onSubmit={() => advance(['person', 'email'], 'passkey')}
                    />
                    <PrimaryButton
                        label={copy.next}
                        icon="back"
                        trailing
                        onPress={() => advance(['person', 'email'], 'passkey')}
                    />
                    <BackLink onPress={() => go('community', 'back')} />
                </section>
            )}
            {step === 'passkey' && <Passkey details={details} register={register} back={() => go('person', 'back')} />}
        </Outside>
    );
}

function Waiting({ domain, reference, approved }: { domain: string; reference: string; approved: boolean }) {
    const { copy } = useLocale();
    const [announced, setAnnounced] = useState(false);
    const [copied, setCopied] = useState(false);
    const command = `ground setup:approve ${reference}`;
    const line = useRef<HTMLElement>(null);

    useEffect(() => {
        let second = 0;
        const first = window.requestAnimationFrame(() => {
            second = window.requestAnimationFrame(() => setAnnounced(true));
        });
        return () => {
            window.cancelAnimationFrame(first);
            window.cancelAnimationFrame(second);
        };
    }, []);

    async function copyCommand() {
        try {
            await navigator.clipboard.writeText(command);
        } catch {
            const selection = window.getSelection();
            if (!line.current || !selection) {
                return;
            }
            const range = document.createRange();
            range.selectNodeContents(line.current);
            selection.removeAllRanges();
            selection.addRange(range);
            if (!document.execCommand('copy')) {
                return;
            }
            selection.removeAllRanges();
        }
        setCopied(true);
    }

    return (
        <section className="waiting">
            <p className="domain">{domain}</p>
            <h1>{copy.operator}</h1>
            <p className="intro">{copy.intro}</p>
            <dl className="request">
                <div className="reference">
                    <dt>{copy.reference}</dt>
                    <dd>
                        <code>{reference}</code>
                    </dd>
                </div>
                <div className="command">
                    <dt>{copy.command}</dt>
                    <dd className="line">
                        <code ref={line}>{reference ? command : ''}</code>
                        <button type="button" className="copy" aria-live="polite" onClick={() => void copyCommand()}>
                            <Icon name={copied ? 'check' : 'copy'} />
                            {copied ? copy.copied : copy.copy}
                        </button>
                    </dd>
                </div>
            </dl>
            <div className="status" role="status" aria-live="polite" aria-atomic="true">
                {approved ? <Approved reference={reference} /> : announced ? copy.waiting : null}
            </div>
            <p className="resume">{copy.resume}</p>
        </section>
    );
}

function Passkey({
    details,
    register,
    back,
}: {
    details: Details;
    register: () => Promise<boolean>;
    back: () => void;
}) {
    const { copy } = useLocale();
    const [cancelled, setCancelled] = useState(false);

    async function create() {
        setCancelled(false);
        if (!(await register())) {
            setCancelled(true);
        }
    }

    return (
        <section className="pass split">
            <div className="owner">
                <Position number={3} />
                <h1>{copy.keyTitle}</h1>
                <div className="person">
                    <strong>{details.person.trim()}</strong>
                    <span>{breakable(details.email.trim())}</span>
                </div>
            </div>
            <div className="confirmation">
                <div className="note">
                    <Icon name="eye" />
                    <p className="disclosure">{copy.operatorAccess}</p>
                </div>
                <div className="note">
                    <Icon name="device" />
                    <p className="prompt">{copy.split}</p>
                </div>
                <PrimaryButton
                    label={copy.register}
                    icon="key"
                    describedBy={cancelled ? 'passkey-error' : undefined}
                    onPress={create}
                />
                {cancelled && (
                    <Message problem id="passkey-error">
                        {copy.cancelled}
                    </Message>
                )}
                <BackLink onPress={back} />
            </div>
        </section>
    );
}

function Position({ number }: { number: number }) {
    const { copy } = useLocale();

    return (
        <p className="position">
            <span className="sr">{copy.step} </span>
            {fill(copy.count, { n: String(number) })}
        </p>
    );
}

function Approved({ reference }: { reference: string }) {
    const { copy } = useLocale();
    const [before, after] = copy.approved.split('{code}');

    return (
        <>
            <Icon name="approved" />
            <span>
                {before}
                <code>{reference}</code>
                {after}
            </span>
        </>
    );
}

function BackLink({ onPress }: { onPress: () => void }) {
    const { copy } = useLocale();

    return (
        <button type="button" className="back-link" onClick={onPress}>
            <Icon name="back" />
            {copy.back}
        </button>
    );
}

function breakable(email: string): ReactNode[] {
    return email.split(/(?<=[@._-])/).flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, part]));
}

function startOver() {
    router.visit('/setup', { replace: true, preserveState: false });
}

function firstStep(status: SetupStatus | null): Step {
    if (!status) {
        return 'opening';
    }
    return status.state === 'approved' ? 'community' : 'waiting';
}

function problemsOf(details: Details, rejected: Partial<Details>): Set<keyof Details> {
    const problems = new Set<keyof Details>();
    if (!details.community.trim()) {
        problems.add('community');
    }
    if (!details.person.trim()) {
        problems.add('person');
    }
    if (!EMAIL.test(details.email.trim())) {
        problems.add('email');
    }
    (Object.keys(rejected) as (keyof Details)[])
        .filter((field) => rejected[field] === details[field])
        .forEach((field) => problems.add(field));
    return problems;
}

function headingOf(step: Step, copy: ReturnType<typeof useLocale>['copy']): string {
    return {
        opening: 'Ground',
        waiting: copy.operator,
        community: copy.naming,
        person: copy.who,
        passkey: copy.keyTitle,
    }[step];
}

function fly({ sheet, word, type }: Flight, target: HTMLElement) {
    const [symbol, name] = [...target.children] as HTMLElement[];
    const box = target.getBoundingClientRect();
    const end = name.getBoundingClientRect();
    const stacked = sheet.bottom <= word.top;
    const timing = { duration: 680, easing: 'cubic-bezier(.27,.07,.16,1)' };
    const frames = Array.from({ length: 17 }, (_, index) => index / 16);

    target.style.width = `${box.width}px`;
    target.style.height = `${box.height}px`;
    target.classList.add('moving');
    symbol.animate(
        frames.map((t) => ({
            left: `${(sheet.left - box.left) * (1 - t) ** (stacked ? 3 : 1)}px`,
            top: `${(sheet.top - box.top) * (1 - t) - (stacked ? 0.42 * sheet.width * t * (1 - t) : 0)}px`,
            width: `${sheet.width * (1 - t) + box.height * t}px`,
        })),
        timing,
    );
    const travel = name.animate(
        frames.map((t) => ({
            left: `${word.left * (1 - t) + end.left * t - box.left + (stacked ? 1.65 * sheet.width * t * (1 - t) : 0)}px`,
            top: `${word.top * (1 - t) + end.top * t - box.top}px`,
            lineHeight: `${word.height * (1 - t) + end.height * t}px`,
            ...(t === 0 ? type : {}),
        })),
        timing,
    );
    travel.onfinish = () => {
        target.classList.remove('moving');
        target.removeAttribute('style');
    };
}

function useKeepFocusedFieldVisible() {
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) {
            return;
        }
        const reveal = () => {
            const focused = document.activeElement;
            if (focused instanceof HTMLInputElement) {
                focused.scrollIntoView({ block: 'center' });
            }
        };
        viewport.addEventListener('resize', reveal);
        return () => viewport.removeEventListener('resize', reveal);
    }, []);
}
