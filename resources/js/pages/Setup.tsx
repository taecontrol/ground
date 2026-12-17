import { Head, router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Logo } from '@/components/brand/Brand';
import { PasskeyStep, type RegistrationProblem } from '@/components/outside/PasskeyStep';
import { Approved, Waiting } from '@/components/outside/Waiting';
import { PersonQuestion, Question, questionLead } from '@/components/outside/Question';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { AddressHelp, Title } from '@/components/outside/Title';
import { Message } from '@/components/ui/Message';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf, isEmail } from '@/lib/address';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { earlierPaths } from '@/lib/history';
import { announceArrival, leave, move, prefersMotion, type Direction } from '@/lib/motion';
import { createPasskey, passkeyIssue } from '@/lib/passkeys';
import {
    discardSetupDraft,
    initialSetup,
    useSetupDraft,
    type Details,
    type FormStep,
    type Step,
} from '@/lib/setupDraft';
import { useKeepFocusedFieldVisible } from '@/lib/viewport';
import type { SetupStatus, SharedProps } from '@/types';

interface Props extends SharedProps {
    status: SetupStatus | null;
    setupStep?: FormStep;
}

type PasskeyOptions =
    | Parameters<typeof createPasskey>[0]
    | { errors: Partial<Record<'community' | 'name' | 'email', string[]>> };

interface Flight {
    sheet: DOMRect;
    word: DOMRect;
    type: Keyframe;
}

const APPROVED_MILLISECONDS = 650;
const SUNK: Record<Step, 0 | 1 | 2 | 3> = { opening: 0, waiting: 0, community: 1, person: 2, passkey: 3 };

export default function Setup() {
    const {
        props: { status, app_url, setupStep },
        flash,
    } = usePage<Props>();
    const { copy } = useLocale();
    const [{ step, details }, setForm] = useState(() => initialSetup(status, setupStep));
    const [request, setRequest] = useState(status);
    const reference = request?.reference ?? '';
    const approved = request?.state === 'approved';
    useSetupDraft(request, step, details, reopenSetup);
    const [checked, setChecked] = useState<Set<keyof Details>>(new Set());
    const [rejected, setRejected] = useState<Partial<Details>>({});
    const [leaving, setLeaving] = useState(false);
    const [startError, setStartError] = useState<'startFailed' | 'wrongAddress' | 'noPasskeys' | null>(null);
    const outside = useRef<HTMLDivElement>(null);
    const brand = useRef<HTMLDivElement>(null);
    const flight = useRef<Flight | null>(null);

    const setStep = useCallback((step: Step) => setForm((form) => ({ ...form, step })), []);
    const go = useCallback(
        (next: Step, direction?: Direction) => {
            move(() => {
                setStep(next);
                setChecked(new Set());
            }, direction);
        },
        [setStep],
    );

    useEffect(() => {
        const main = outside.current?.querySelector('main');
        if (step === 'opening') {
            if (flash.setupEnded) main?.querySelector('button')?.focus();
            return;
        }
        const target =
            main?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
            main?.querySelector('input') ??
            main?.querySelector('h1');
        main?.scrollTo(0, 0);
        target?.focus({ preventScroll: true });
    }, [step, flash.setupEnded, approved]);

    useEffect(() => {
        if (!approved || step === 'waiting' || step === 'opening' || setupStep === step) return;
        const entry = {
            url: step === 'community' ? '/setup' : '/setup?step=' + SUNK[step],
            preserveState: true,
            props: (props: SharedProps) => ({ ...props, status: request, setupStep: step }),
        };
        if (setupStep && SUNK[setupStep] < SUNK[step]) {
            router.push(entry);
        } else {
            router.replace(entry);
        }
    }, [approved, request, setupStep, step]);

    useKeepFocusedFieldVisible();

    async function start() {
        const issue = passkeyIssue(app_url);
        setStartError(issue);
        if (issue) return;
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
        if (reply.status === 404) {
            reopenSetup();
            return;
        }
        if (!reply.ok || !reply.body) {
            exits.forEach((exit) => exit.cancel());
            setLeaving(false);
            setStartError('startFailed');
            return;
        }
        setRequest(reply.body);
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
    const change = (field: keyof Details) => (value: string) =>
        setForm((form) => ({ ...form, details: { ...form.details, [field]: value } }));
    const advance = (fields: (keyof Details)[], next: FormStep) => {
        if (fields.some((field) => problems.has(field))) {
            setChecked(new Set(fields));
            window.requestAnimationFrame(() =>
                outside.current?.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus(),
            );
            return;
        }
        go(next, 'forward');
    };

    function back(previous: FormStep) {
        if (earlierPaths()[0] === '/setup' && initialSetup(request).step === step) {
            window.history.back();
        } else {
            go(previous, 'back');
        }
    }

    function refuse(errors: Partial<Record<'community' | 'name' | 'email', string[]>>) {
        const fields = (['community', 'person', 'email'] as const).filter(
            (field) => errors[field === 'person' ? 'name' : field],
        );
        setRejected(Object.fromEntries(fields.map((field) => [field, details[field]])));
        go(fields.includes('community') ? 'community' : 'person', 'back');
    }

    async function register(): Promise<RegistrationProblem | null> {
        const issue = passkeyIssue(app_url);
        if (issue) return issue;
        const options = await send<PasskeyOptions>('post', '/setup/passkey-options', {
            community: details.community.trim(),
            name: details.person.trim(),
            email: details.email.trim(),
        });
        if (options.status === 404) {
            reopenSetup();
            return null;
        }
        if (options.status === 422 && options.body && 'errors' in options.body) {
            refuse(options.body.errors);
            return null;
        }
        if (!options.body || !('publicKey' in options.body)) {
            return 'failure';
        }
        const credential = await createPasskey(options.body).catch(() => null);
        if (!credential) {
            return 'setupCancelled';
        }
        const reply = await send('post', '/setup', credential);
        if (reply.ok) {
            discardSetupDraft();
            router.clearHistory();
            await leave(outside.current);
            announceArrival();
            window.location.replace('/');
            return null;
        }
        const current = await send<SetupStatus>('get', '/setup/request');
        if (current.status === 404) {
            reopenSetup();
            return null;
        }
        return current.ok && reply.status === 422 ? 'setupRejected' : 'setupUnconfirmed';
    }

    const community = details.community.trim();
    const title = step === 'waiting' && approved ? copy.approvalDone : headingOf(step, copy);
    const scene = step === 'opening' && !leaving ? 'start' : 'steps';

    return (
        <Outside
            deadline={approved && step !== 'waiting' ? request.expires_at : undefined}
            scene={scene}
            sunk={SUNK[step]}
            ref={outside}
            brandless={step === 'opening'}
            brandRef={brand}
        >
            <Head title={step === 'opening' ? 'Ground' : `${title} · Ground`} />
            {step === 'opening' && (
                <section className="w-full flex-none">
                    <h1
                        className={cn(
                            'flex items-center justify-center gap-[0.13em] pr-[0.06em]',
                            'text-[min(13.6vw,22cqh,220px)] leading-none font-extrabold tracking-[-0.033em]',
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
                        describedBy={startError ? 'start-error' : flash.setupEnded ? 'setup-ended' : undefined}
                        pendingLabel={copy.start}
                        onPress={start}
                    />
                    {!startError && flash.setupEnded === true && (
                        <Message id="setup-ended" className="mx-auto mt-5 max-w-[380px]">
                            {copy.setupEnded}
                        </Message>
                    )}
                    {startError && (
                        <Message problem id="start-error" className="mx-auto mt-5 max-w-[306px] max-md:max-w-[270px]">
                            {startError === 'wrongAddress' ? <AddressHelp address={app_url} /> : copy[startError]}
                        </Message>
                    )}
                </section>
            )}
            {step === 'waiting' && request && (
                <Waiting domain={hostOf(app_url)} request={request} onChange={setRequest} onEnd={reopenSetup} />
            )}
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
                        help={copy.nameHelp}
                        surface="outside"
                        className="mt-8 max-md:mt-[26px]"
                        errorClassName="mt-3.5 leading-[1.45] max-md:mt-2.5 max-md:leading-[1.5]"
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
                    onBack={() => back('community')}
                />
            )}
            {step === 'passkey' && (
                <PasskeyStep
                    number={3}
                    total={3}
                    community={community}
                    name={details.person.trim()}
                    email={details.email.trim()}
                    register={register}
                    back={() => back('person')}
                />
            )}
        </Outside>
    );
}

function reopenSetup() {
    discardSetupDraft();
    router.clearHistory();
    router.visit('/', {
        replace: true,
        onSuccess: (page) => {
            if (page.component === 'Setup' && !page.props.status) {
                router.flash('setupEnded', true);
            }
        },
        onNetworkError: () => window.location.assign('/'),
    });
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
        waiting: copy.waiting,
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
