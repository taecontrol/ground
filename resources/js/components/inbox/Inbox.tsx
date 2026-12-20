import { lazy, Suspense, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AgentBadge, Byline } from '@/components/notes/Attribution';
import { CardAssignee } from '@/components/notes/CardAssignee';
import { CardStateIcon } from '@/components/notes/CardStateIcon';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button, pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { dueDate } from '@/lib/dates';
import { useInbox, type InboxRow, type Reading } from './useInbox';

const NoteBody = lazy(() => import('@/components/search/NoteBody'));
const wide = '(min-width: 1090px)';

function subscribe(notify: () => void) {
    const media = window.matchMedia(wide);
    media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
}

function Deadline({ date, today }: { date: string; today: string }) {
    const { copy, locale } = useLocale();
    const days = (Date.parse(date) - Date.parse(today)) / 86400000;
    const label =
        days === -1
            ? copy.dueYesterday
            : days === 0
              ? copy.dueToday
              : days === 1
                ? copy.dueTomorrow
                : fill(days < 0 ? copy.overdueOn : copy.dueOn, { date: dueDate(date, locale) });
    return (
        <time
            dateTime={date}
            className={cn('ml-auto flex items-center gap-1 text-[13px] font-medium text-sub', days < 0 && 'text-red')}
        >
            <Icon name="calendar" className="size-4" />
            {label}
        </time>
    );
}

function RequestText({
    row,
    today,
    person,
    detail = false,
}: {
    row: InboxRow;
    today: string;
    person: number;
    detail?: boolean;
}) {
    const { copy } = useLocale();
    const sender = row.sender;
    const message =
        row.message ??
        (row.explicit ? (sender.id === person ? copy.inboxSaved : copy.inboxAsked) : copy.inboxAssignment);
    return (
        <span className="flex w-full items-start gap-3 wrap-anywhere">
            <MemberAvatar member={{ ...sender, agent: sender.kind === 'agent' }} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-1.5 text-[16px] leading-[1.4] font-semibold">
                    {sender.name}
                    {sender.kind === 'agent' && (
                        <span className="inline-flex group-data-[expanded]:[&>span]:bg-white">
                            <AgentBadge writer={sender} />
                        </span>
                    )}
                    {row.due && <Deadline date={row.due} today={today} />}
                </span>
                <span className="text-[17px] leading-[1.4] text-pretty whitespace-pre-wrap">{message}</span>
                {row.proposal && row.proposal !== message && (
                    <span className="text-[15px] whitespace-pre-wrap text-sub">{row.proposal}</span>
                )}
                {row.assigned && row.explicit && (
                    <span className="flex items-center gap-1 text-[14px] font-medium text-blue">
                        <Icon name="user" className="size-4" />
                        {copy.assignedToYou}
                    </span>
                )}
                {!detail && (
                    <span className="mt-1 flex items-center gap-1.5 text-[14px] leading-5 text-sub">
                        <span className="max-w-[50%] truncate">{row.space}</span>
                        <span aria-hidden>·</span>
                        <span className="truncate">{row.title.trim() || copy.untitled}</span>
                    </span>
                )}
            </span>
        </span>
    );
}

function Note({ row, note, today }: { row: InboxRow; note: Reading | null; today: string }) {
    const { copy, locale } = useLocale();
    const current = note?.number === row.number ? note : null;
    const card = current?.card.value;
    return (
        <article
            aria-labelledby="inbox-title"
            className="@container min-w-0 flex-1 wrap-anywhere min-[1090px]:overflow-y-auto"
        >
            <header className="flex min-h-16 items-center gap-3 border-b border-rule px-6 text-[14px] font-medium max-[1090px]:min-h-14 max-[1090px]:px-5">
                <span className="text-sub">{row.space}</span>
                <span className="shrink-0 border-l border-rule pl-3">
                    {fill(copy.noteNumber, { n: String(row.number) })}
                </span>
            </header>
            <div className="mx-auto max-w-[826px] px-11 pt-7 pb-12 @max-[680px]:px-6 @max-[580px]:px-5 @max-[580px]:pt-5">
                {current && <Byline origin={current.origin} />}
                <h2
                    id="inbox-title"
                    className="mt-2 text-[31px] leading-[1.18] font-bold tracking-[-0.025em] text-balance @max-[580px]:text-[25px]"
                >
                    {row.title.trim() || copy.untitled}
                </h2>
                {current?.state && card && (
                    <dl className="mt-5 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-7 border-y border-rule py-2 text-[14px] text-sub max-md:gap-x-5 [&>dd]:flex [&>dd]:min-h-10 [&>dd]:items-center [&>dd]:gap-2 [&>dd]:text-[15px] [&>dd]:font-medium [&>dd]:text-ink">
                        <dt>{copy.cardState}</dt>
                        <dd>
                            <CardStateIcon state={current.state} />
                            {current.state[locale]}
                        </dd>
                        <dt>{copy.cardAssignee}</dt>
                        <dd>
                            <CardAssignee assignee={card.assignee} view="note" lostAccess={false} />
                        </dd>
                        {card.due && (
                            <>
                                <dt>{copy.cardDue}</dt>
                                <dd>
                                    <Icon name="calendar" className="size-6 text-sub" />
                                    <time
                                        dateTime={card.due}
                                        className={cn(!current.state.finished && card.due < today && 'text-red')}
                                    >
                                        {dueDate(card.due, locale)}
                                    </time>
                                </dd>
                            </>
                        )}
                    </dl>
                )}
                <div className={cn('mt-5', !card && 'border-t border-rule pt-5')}>
                    {current && (
                        <Suspense>
                            <NoteBody note={current} />
                        </Suspense>
                    )}
                </div>
            </div>
        </article>
    );
}

export function Inbox({ person, children }: { person: number; children: ReactNode }) {
    const { copy } = useLocale();
    const { data, selected, select, clear, busy, problem, retry } = useInbox(person);
    const split = useSyncExternalStore(
        subscribe,
        () => window.matchMedia(wide).matches,
        () => false,
    );
    const [detail, setDetail] = useState<number>();
    const activeRow = useRef<HTMLButtonElement>(null);
    const backButton = useRef<HTMLButtonElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const reading = !split && detail !== undefined && selected?.number === detail;
    const previous = useRef<number>(undefined);
    const id = selected?.number;
    const error = problem?.number === id ? problem?.message : undefined;

    useLayoutEffect(() => {
        if (reading) backButton.current?.focus();
        else if (previous.current !== undefined && previous.current !== id) {
            setDetail(undefined);
            (activeRow.current ?? heading.current)?.focus();
        }
        previous.current = id;
    }, [id, reading]);
    useLayoutEffect(() => {
        if (split) activeRow.current?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }, [split, id, error]);

    const title = (
        <h1 ref={heading} tabIndex={-1} className="text-[24px] outline-none">
            {copy.inbox}
        </h1>
    );
    if (!data || !selected)
        return (
            <>
                <header className="px-6 py-5">{title}</header>
                {data === null ? (
                    <div className="mx-5">
                        <Message problem>
                            {problem?.message === 'unconfirmed' ? copy.unconfirmed : copy.inboxFailed}
                        </Message>
                        <Button variant="link" onClick={retry}>
                            {copy.retryCard}
                        </Button>
                    </div>
                ) : data ? (
                    children
                ) : (
                    <span role="status" className="sr-only">
                        {copy.loadingInbox}
                    </span>
                )}
            </>
        );
    function back() {
        setDetail(undefined);
        requestAnimationFrame(() => activeRow.current?.focus());
    }
    const { rows, note, today } = data;
    const url = selected.conversation_url;
    const actions = (
        <div className={cn('mt-4', split && 'motion-safe:animate-[open_150ms_ease-out_both]')}>
            <div className="flex flex-wrap items-center gap-2">
                <Button key={selected.revision} variant="primary" aria-disabled={busy} aria-busy={busy} onClick={clear}>
                    {copy.clearInbox}
                </Button>
                {url && /^https?:\/\//i.test(url) && (
                    <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                            pressable,
                            'min-h-[34px] gap-[5px] rounded-small px-[9px] text-[14px] font-medium hover:bg-hover max-md:min-h-11',
                        )}
                    >
                        {copy.openConversation}
                        <Icon name="open" className="size-4" />
                    </a>
                )}
            </div>
            {error && (
                <Message problem className="mt-2 text-[14px]">
                    {copy[error]}
                </Message>
            )}
        </div>
    );
    const reader = <Note key={selected.number} row={selected} note={note} today={today} />;
    return (
        <div
            className="flex min-h-0 flex-1 max-[1090px]:flex-col"
            onKeyDown={(event) => {
                if (reading && event.key === 'Escape') back();
            }}
        >
            <section className="flex min-h-0 min-w-0 flex-1 flex-col min-[1090px]:w-[clamp(420px,42%,510px)] min-[1090px]:flex-none min-[1090px]:border-r min-[1090px]:border-rule">
                <header className="flex min-h-16 items-center border-b border-rule px-6 max-md:min-h-14 max-md:px-5">
                    {reading ? (
                        <Button
                            ref={backButton}
                            variant="ghost"
                            className="-ml-2 gap-2 text-[15px] text-ink"
                            onClick={back}
                        >
                            <Icon name="back" />
                            {copy.inbox}
                        </Button>
                    ) : (
                        title
                    )}
                </header>
                <ol className={cn('min-h-0 flex-1 overflow-y-auto p-2.5 max-md:p-2', reading && 'hidden')}>
                    {rows.map((row, i) => {
                        const active = split && selected === row;
                        return (
                            <li
                                key={row.number}
                                data-expanded={active ? '' : undefined}
                                className={cn(
                                    'group relative rounded-field',
                                    active && 'bg-sky pb-4',
                                    !active &&
                                        (!split || rows[i + 1] !== selected) &&
                                        i < rows.length - 1 &&
                                        'after:absolute after:inset-x-3 after:bottom-0 after:border-b after:border-rule/75',
                                )}
                            >
                                <Button
                                    variant="plain"
                                    ref={selected === row ? activeRow : undefined}
                                    className={cn(
                                        'w-full bg-transparent px-3.5 pt-5 pb-0 text-left font-normal focus-visible:-outline-offset-3 max-md:px-3',
                                        active ? 'cursor-default' : 'pb-5 hover:bg-tint',
                                    )}
                                    aria-current={active || undefined}
                                    aria-disabled={busy}
                                    onClick={() => {
                                        if (busy) return;
                                        select(row.number);
                                        setDetail(split ? undefined : row.number);
                                    }}
                                >
                                    <RequestText row={row} person={person} today={today} />
                                </Button>
                                {active && <div className="pr-3.5 pl-16">{actions}</div>}
                            </li>
                        );
                    })}
                </ol>
                {reading && (
                    <div className="min-h-0 flex-1 overflow-y-auto motion-safe:animate-[dock_180ms_ease-out_both]">
                        <div data-expanded="" className="group border-b border-rule bg-sky px-5 py-5">
                            <RequestText row={selected} detail person={person} today={today} />
                            {actions}
                        </div>
                        {reader}
                    </div>
                )}
            </section>
            {split && reader}
        </div>
    );
}
