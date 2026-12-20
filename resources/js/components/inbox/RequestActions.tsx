import { useLayoutEffect, useRef, useState } from 'react';
import { actionSize, Button, pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DateInput } from '@/components/ui/DateInput';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { returnDate, dateLabel, type Action, type Failure } from './requests';

interface Dates {
    today: string;
    until: string | null;
    due: string | null;
    problem?: Failure;
    dismiss: () => void;
}

function Picker({
    today,
    until,
    due,
    problem,
    dismiss,
    cancel,
    commit,
}: Dates & { cancel: () => void; commit: (date: string) => void }) {
    const { copy, locale } = useLocale();
    const label = (value: string) => dateLabel(value, today, locale);
    const tomorrow = returnDate('tomorrow', today);
    const week = returnDate('week', today);
    const [choice, set] = useState(problem?.date ?? until ?? 'tomorrow');
    const date = returnDate(choice, today);
    const box = useRef<HTMLFieldSetElement>(null);
    const invalid = date.length !== 10 || date <= today;
    const custom = ![tomorrow, week].includes(date);
    useLayoutEffect(() => {
        box.current?.querySelector<HTMLElement>('[aria-pressed=true],input')?.focus({ preventScroll: true });
    }, []);
    useLayoutEffect(() => {
        box.current?.scrollIntoView({ block: 'nearest' });
    }, [problem, invalid]);
    function choose(value: string) {
        set(value);
        dismiss();
    }
    return (
        <fieldset
            ref={box}
            className="max-w-[370px] min-w-0 scroll-m-6 text-[15px]"
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    cancel();
                }
            }}
        >
            <legend className="mb-2 font-semibold">{copy.returnWhen}</legend>
            {[tomorrow, week].map((value) => (
                <Button
                    key={value}
                    variant="plain"
                    aria-pressed={date === value}
                    className="w-full gap-2 rounded-small bg-transparent px-2 py-1 font-medium hover:bg-surface/60 aria-pressed:bg-surface aria-pressed:text-blue"
                    onClick={() => choose(value === tomorrow ? 'tomorrow' : 'week')}
                >
                    <Icon name="check" className={cn('size-4', date !== value && 'invisible')} />
                    {value === tomorrow ? copy.tomorrow : copy.oneWeek}
                    <time dateTime={value} className="ml-auto text-[14px]">
                        {label(value)}
                    </time>
                </Button>
            ))}
            <label
                className={cn(
                    'relative flex min-h-11 items-center gap-2 rounded-small px-2 font-medium focus-within:outline-2 focus-within:outline-focus hover:bg-surface/60',
                    custom && 'bg-surface text-blue',
                )}
            >
                <Icon name="check" className={cn('size-4', !custom && 'invisible')} />
                <span>{copy.anotherDate}</span>

                <DateInput
                    aria-label={copy.anotherDate}
                    value={date}
                    min={tomorrow}
                    aria-invalid={invalid}
                    className="text-[14px] focus-visible:inset-auto focus-visible:right-2 focus-visible:w-[138px]"
                    onChange={(event) => choose(event.target.value)}
                />
                <span className="pointer-events-none ml-auto flex items-center gap-1 text-[14px] peer-focus-visible:invisible">
                    {custom && date && label(date)}
                    <Icon name="calendar" className="size-4" />
                </span>
            </label>
            {invalid && (
                <p role="alert" className="text-[14px] text-red">
                    {copy.futureDate}
                </p>
            )}
            {due && <p className="mt-2 text-[14px] text-sub">{fill(copy.dueUnchanged, { date: label(due) })}</p>}
            {problem && (
                <Message problem className="mt-2 text-[14px]">
                    {copy[problem.message]}
                </Message>
            )}
            <div className="mt-3 flex items-center gap-2">
                <Button
                    variant="primary"
                    disabled={invalid || date === until}
                    className="disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={() => commit(choice)}
                >
                    {problem ? copy.retryCard : until ? copy.saveDate : copy.snooze}
                </Button>
                <Button onClick={cancel}>{copy.cancel}</Button>
            </div>
        </fieldset>
    );
}

interface Props extends Dates {
    source?: boolean;
    active?: boolean;
    busy: boolean;
    url?: string | null;
    act: (action: Action) => void;
}

export function RequestActions({ source, active = true, busy, url, act, ...dates }: Props) {
    const { today, until, dismiss, problem } = dates;
    const { copy, locale } = useLocale();
    const [editing, edit] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const picking = !busy && (editing || !!problem?.date);
    function close() {
        edit(false);
        dismiss();
        requestAnimationFrame(() => trigger.current?.focus());
    }
    function submit(action: Action) {
        if (busy) return;
        edit(false);
        act(action);
        if (source) requestAnimationFrame(() => trigger.current?.focus());
    }
    return (
        <div className={cn('mt-4', source && 'mb-4', source && active && 'rounded-field bg-sky px-4 py-3')}>
            {picking ? (
                <Picker
                    {...dates}
                    dismiss={() => {
                        edit(true);
                        dismiss();
                    }}
                    cancel={close}
                    commit={(until) => submit({ until })}
                />
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {!active ? (
                            <Button variant="soft" onClick={() => submit('save')}>
                                <Icon name="inbox" />
                                {copy.saveForLater}
                            </Button>
                        ) : (
                            <>
                                {source && (
                                    <span
                                        role="status"
                                        className={cn(
                                            'flex items-center gap-2 text-[15px] font-medium text-deep',
                                            until ? 'w-full pb-1' : 'mr-auto',
                                        )}
                                    >
                                        <Icon name={until ? 'clock' : 'inbox'} />
                                        {until
                                            ? fill(copy.returnsToInbox, { date: dateLabel(until, today, locale) })
                                            : copy.inYourInbox}
                                    </span>
                                )}
                                {(until || !source) && (
                                    <Button
                                        variant="primary"
                                        aria-disabled={busy}
                                        aria-busy={busy}
                                        onClick={() => submit(until ? 'return' : 'clear')}
                                    >
                                        {until ? copy.returnToInbox : copy.clearInbox}
                                    </Button>
                                )}
                                <Button
                                    ref={trigger}
                                    aria-disabled={busy}
                                    onClick={() => {
                                        if (!busy) {
                                            dismiss();
                                            edit(true);
                                        }
                                    }}
                                >
                                    <Icon name="clock" />
                                    {until ? copy.changeDate : copy.snooze}
                                </Button>
                                {!until && url && /^https?:\/\//i.test(url) && (
                                    <a
                                        href={url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn(
                                            pressable,
                                            actionSize,
                                            '-ml-2 gap-[5px] rounded-small px-[9px] text-[14px] font-medium hover:bg-hover',
                                        )}
                                    >
                                        {copy.openConversation}
                                        <Icon name="open" className="size-4" />
                                    </a>
                                )}
                            </>
                        )}
                    </div>
                    {problem && (
                        <Message problem className="mt-2 text-[14px]">
                            {copy[problem.message]}
                        </Message>
                    )}
                </>
            )}
        </div>
    );
}
