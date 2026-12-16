import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Logo } from '@/components/brand/Brand';
import { PasskeyStep } from '@/components/outside/PasskeyStep';
import { PersonQuestion, Question, questionLead } from '@/components/outside/Question';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Domain, Title } from '@/components/outside/Title';
import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Page } from '@/components/ui/Page';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf, isEmail } from '@/lib/address';
import { send } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { enterHome, move, prefersMotion, reopen, type Direction } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import { useKeepFocusedFieldVisible } from '@/lib/viewport';
import type { SetupStatus, SharedProps } from '@/types';

type Step = 'opening' | 'waiting' | 'community' | 'person' | 'passkey';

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

const POLL_MILLISECONDS = 2000;
const APPROVED_MILLISECONDS = 650;
const SUNK: Record<Step, 0 | 1 | 2 | 3> = { opening: 0, waiting: 0, community: 1, person: 2, passkey: 3 };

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
        move(() => {
            setStep(next);
            setChecked(new Set());
        }, direction);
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
        const opening = outside.current?.querySelector<HTMLElement>('section');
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
        outside.current?.querySelector('section')?.animate(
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
        <Outside scene={scene} sunk={SUNK[step]} ref={outside} brandless={step === 'opening'} brandRef={brand}>
            <Head title={step === 'opening' ? 'Ground' : `${headingOf(step, copy)} · Ground`} />
            {step === 'opening' && (
                <section className="w-full flex-none">
                    <h1
                        className={cn(
                            'flex items-center justify-center gap-[0.13em] pr-[0.06em]',
                            'text-[min(13.6vw,22cqh,220px)] leading-none font-[655] tracking-[-0.033em]',
                            'max-md:flex-col max-md:gap-[0.26em] max-md:p-0 max-md:text-[min(24vw,15cqh)]',
                        )}
                    >
                        <Logo markClassName="mt-[0.05em] w-[0.88em] max-md:m-0 max-md:w-[1em]" />
                    </h1>
                    <p
                        className={cn(
                            'mx-auto mt-6 mb-[42px] text-[clamp(18px,1.85vw,28px)] tracking-[-0.022em] text-balance text-white',
                            'max-md:mt-5 max-md:mb-[38px] max-md:max-w-[280px] max-md:text-[19px] max-md:leading-[1.34]',
                        )}
                    >
                        {copy.description}
                    </p>
                    <RaisedButton
                        label={copy.start}
                        icon="back"
                        trailing
                        size="xl"
                        describedBy={unstarted ? 'start-error' : undefined}
                        pendingLabel={copy.start}
                        onPress={start}
                    />
                    {unstarted && (
                        <Message problem id="start-error" className="mx-auto mt-5 max-w-[306px] max-md:max-w-[270px]">
                            {copy.startFailed}
                        </Message>
                    )}
                </section>
            )}
            {step === 'waiting' && <Waiting domain={hostOf(app_url)} reference={reference} approved={approved} />}
            {step === 'community' && (
                <Question number={1} total={3} onNext={() => advance(['community'], 'person')}>
                    <div className={cn(questionLead, 'flex items-center justify-center gap-[7px]')}>
                        <Approved reference={reference} />
                    </div>
                    <Title id="community-heading">
                        <label htmlFor="community">{copy.naming}</label>
                    </Title>
                    <TextField
                        name="community"
                        surface="outside"
                        className="mt-8 max-md:mt-[26px]"
                        autoComplete="organization"
                        maxLength={80}
                        labelledBy="community-heading"
                        value={details.community}
                        error={errorOf('community')}
                        onChange={change('community')}
                        onSubmit={() => advance(['community'], 'person')}
                    />
                </Question>
            )}
            {step === 'person' && (
                <PersonQuestion
                    number={2}
                    total={3}
                    context={fill(copy.admin, { community })}
                    person={details.person}
                    email={details.email}
                    personError={errorOf('person')}
                    emailError={errorOf('email')}
                    onPerson={change('person')}
                    onEmail={change('email')}
                    onNext={() => advance(['person', 'email'], 'passkey')}
                    onBack={() => go('community', 'back')}
                />
            )}
            {step === 'passkey' && (
                <PasskeyStep
                    number={3}
                    total={3}
                    name={details.person.trim()}
                    email={details.email.trim()}
                    register={register}
                    back={() => go('person', 'back')}
                />
            )}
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
        if (await copyText(command, line.current)) {
            setCopied(true);
        }
    }

    return (
        <Page className="max-w-[530px]">
            <Domain>{domain}</Domain>
            <Title>{copy.operator}</Title>
            <p
                className={cn(
                    'mx-auto mt-5 max-w-[490px] text-[18px] text-balance text-sky',
                    'max-md:mt-4 max-md:text-[17px] max-md:tracking-[0.01em]',
                )}
            >
                {copy.intro}
            </p>
            <dl className="mt-8 mb-[22px] max-md:mt-6 max-md:mb-[18px]">
                <div>
                    <dt>{copy.reference}</dt>
                    <dd>
                        <code className="block min-h-[1.4em] text-[46px] tracking-[0.025em] max-md:text-[38px]">
                            {reference}
                        </code>
                    </dd>
                </div>
                <div className="mt-[18px] text-left max-md:relative max-md:mt-3">
                    <dt className="max-md:flex max-md:h-11 max-md:items-center">{copy.command}</dt>
                    <dd
                        className={cn(
                            'mt-1.5 flex items-center justify-between gap-2.5 rounded-[22px] bg-deep py-2.5 pr-2.5 pl-5',
                            'max-md:mt-2.5 max-md:justify-center max-md:rounded-field max-md:p-3.5',
                        )}
                    >
                        <code ref={line} className="text-[17px] wrap-anywhere select-all max-md:text-[min(4.1vw,17px)]">
                            {reference ? command : ''}
                        </code>
                        <button
                            type="button"
                            className={cn(
                                pressable,
                                'gap-1.5 bg-white px-[15px] py-2.5 text-[15px] font-[570] text-[#1435bb] md:hover:bg-sky',
                                'max-md:absolute max-md:top-0 max-md:right-0 max-md:bg-[#1534c3] max-md:text-white',
                            )}
                            aria-live="polite"
                            onClick={() => void copyCommand()}
                        >
                            <Icon name={copied ? 'check' : 'copy'} />
                            {copied ? copy.copied : copy.copy}
                        </button>
                    </dd>
                </div>
            </dl>
            <div
                className={cn(
                    'mb-1.5 flex min-h-[27px] items-center justify-center gap-[13px] text-[18px] font-[585]',
                    approved && 'gap-[7px]',
                    !approved &&
                        announced &&
                        "before:size-2.5 before:rounded-full before:bg-amber before:shadow-[0_0_0_5px_#ffdb7938] before:content-['']",
                    !approved && announced && 'motion-safe:before:animate-[pulse_2.4s_ease-in-out_infinite]',
                )}
                role="status"
                aria-live="polite"
                aria-atomic="true"
            >
                {approved ? <Approved reference={reference} /> : announced ? copy.waiting : null}
            </div>
            <p className="mx-auto max-w-[435px] text-balance text-sky max-md:tracking-[0.01em]">{copy.resume}</p>
        </Page>
    );
}

function Approved({ reference }: { reference: string }) {
    const { copy } = useLocale();
    const [before, after] = copy.approved.split('{code}');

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
    if (!isEmail(details.email.trim())) {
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
    target.dataset.moving = '';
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
        delete target.dataset.moving;
        target.removeAttribute('style');
    };
}
