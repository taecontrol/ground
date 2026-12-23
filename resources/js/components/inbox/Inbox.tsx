import { NoteTitle } from '@/components/notes/NoteTitle';
import { ReferenceErrors } from '@/components/notes/CardReference';
import { useFailing, useLocalDraft } from '@/components/notes/saving';
import { useReply } from './useReply';
import { ReplyStatus } from './RequestHistory';
import { Trigger, ReadOnly, Workspace, useWide } from './ReplyEditor';
import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AgentBadge, Byline } from '@/components/notes/Attribution';
import { CardAssignee } from '@/components/notes/CardAssignee';
import { CardStateIcon } from '@/components/notes/CardStateIcon';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Loading } from '@/components/ui/Loading';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { dueDate } from '@/lib/dates';
import { useDetail } from '@/lib/detail';
import { useKeptPlace } from '@/lib/keptPlace';
import { RequestActions } from './RequestActions';
import { dateLabel, type Action } from './requests';
import { useInbox, type Inbox as InboxData, type InboxRow, type Reading } from './useInbox';

type EditorModule = typeof import('./InboxEditor');
const NoteBody = lazy(() => import('@/components/search/NoteBody'));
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

export function RequestText({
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
    const failing = useFailing();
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
                        <span className="inline-flex group-data-[expanded]:[&>span]:bg-surface">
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
                        <span className="min-w-16 truncate">
                            <NoteTitle number={row.number} title={row.title} />
                        </span>
                        {failing.includes(row.number) && <span className="shrink-0 text-red">{copy.notSaved}</span>}
                    </span>
                )}
            </span>
        </span>
    );
}

export function Note({ row, note, today }: { row: InboxRow; note: Reading | null; today: string }) {
    const { copy, locale } = useLocale();
    const current = note?.number === row.number ? note : null;
    const card = current?.card.value;
    const draft = useLocalDraft(current && !current.can_write ? current.number : undefined);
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
                {draft && (
                    <Message problem className="mb-4">
                        {copy.saveStopped}
                        <span className="mt-2 block whitespace-pre-wrap text-ink select-all">
                            {[draft.title, draft.tags.join(' · '), draft.body].filter(Boolean).join('\n\n')}
                        </span>
                    </Message>
                )}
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
                                        className={cn(
                                            current.state.category !== 'finished' && card.due < today && 'text-red',
                                        )}
                                    >
                                        {dueDate(card.due, locale)}
                                    </time>
                                </dd>
                            </>
                        )}
                    </dl>
                )}
                {current?.tags?.length ? <p className="mt-3 text-[14px] text-sub">{current.tags.join(' · ')}</p> : null}
                {card?.external_reference && <p className="mt-2 text-[14px] text-sub">{card.external_reference}</p>}
                <div className={cn('mt-5', !card && 'border-t border-rule pt-5')}>
                    <Suspense fallback={<Loading shape="text" />}>
                        {current ? <NoteBody note={current} /> : <Loading shape="text" />}
                    </Suspense>
                </div>
            </div>
        </article>
    );
}

type Props = { person: number; initial?: InboxData; awaited?: boolean; children: ReactNode };

export function Inbox(props: Props) {
    return (
        <ReferenceErrors key={props.person}>
            <Requests {...props} />
        </ReferenceErrors>
    );
}

function Requests({ person, initial, awaited, children }: Props) {
    const { copy, locale } = useLocale();
    const { data, selected, open, select, act, busy, problem, retry, dismiss } = useInbox(person, initial, awaited);
    const { detail, show, hide, drop } = useDetail('note');
    const [status, announce] = useState('');
    const split = useWide();
    const [editorModule, setEditorModule] = useState<EditorModule | null>();
    useEffect(() => {
        if (data?.note?.can_write && editorModule === undefined) {
            void import('./InboxEditor').then(setEditorModule, () => setEditorModule(null));
        }
    }, [data?.note?.can_write, editorModule]);
    const unsaved = !!useLocalDraft(data?.note?.can_write ? selected?.number : undefined);
    const reply = useReply(
        person,
        selected,
        data?.note,
        (sent) => {
            if (sent) hide();
            retry();
        },
        data ? [...data.rows, ...data.snoozed] : undefined,
        unsaved,
    );
    const editor = reply.editor;
    const reading = !split && selected !== undefined && detail === String(selected.number);
    const openAsked = useEffectEvent(() => {
        const asked = data && [...data.rows, ...data.snoozed].find((row) => String(row.number) === detail);
        if (asked && asked !== selected) select(asked.number, asked.until !== null);
        if (split || !asked) drop();
    });
    const loaded = !!data;
    useLayoutEffect(() => {
        if (loaded && detail !== null) openAsked();
    }, [loaded, detail]);
    const list = useRef<HTMLDivElement>(null);
    useKeptPlace(list, data ? 'inbox' : null);
    const active = useRef<HTMLButtonElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    const backButton = useRef<HTMLButtonElement>(null);
    const previous = useRef<{ id?: number; reading: boolean; until?: string | null }>({ reading: false });
    const id = selected?.number;
    const returnDay = selected?.until;
    const error = problem?.number === id ? problem : undefined;
    useLayoutEffect(() => {
        if (busy) return;
        const last = previous.current;
        if (reading) {
            if (!last.reading && !error?.date) backButton.current?.focus();
        } else if (last.reading || (last.id !== undefined && (last.id !== id || last.until !== returnDay))) {
            hide();
            const target = active.current ?? toggle.current;
            target?.focus({ preventScroll: true });
            target?.closest('li')?.scrollIntoView({ block: 'nearest' });
        }
        previous.current = { id, reading, until: returnDay };
    }, [id, reading, busy, error?.date, returnDay, hide]);
    useLayoutEffect(() => {
        if (split) active.current?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }, [split, id, error, selected?.until]);
    const title = <h1 className="text-[24px]">{copy.inbox}</h1>;
    if (!data)
        return (
            <>
                <header className="flex min-h-16 flex-none items-center border-b border-rule px-6 max-md:min-h-12 max-md:px-5">
                    {title}
                </header>
                {data === null ? (
                    <div className="mx-5 mt-5">
                        <Message problem>
                            {problem?.message === 'unconfirmed' ? copy.unconfirmed : copy.inboxFailed}
                        </Message>
                        <Button variant="link" onClick={retry}>
                            {copy.retryCard}
                        </Button>
                    </div>
                ) : (
                    <Loading shape="inbox" />
                )}
            </>
        );
    const { rows: current, snoozed: later, today } = data;
    const day = (date: string, full = false) => dateLabel(date, today, locale, full);
    async function submit(action: Action) {
        if (!selected) return;
        const until = await act(action);
        if (until === undefined) return;
        const done = until
            ? fill(copy.returnsOn, { date: day(until, true) })
            : action === 'return'
              ? copy.backInInbox
              : copy.removedFromInbox;
        announce(selected.title + '. ' + done);
        hide();
    }
    const actions = selected && (
        <>
            {reply.readonly && <ReadOnly />}
            {editor && <Trigger p={editor} />}
            {!editor?.composing && (
                <RequestActions
                    key={selected.number}
                    until={selected.until}
                    today={today}
                    due={selected.due}
                    url={selected.conversation_url}
                    busy={busy || unsaved}
                    problem={error}
                    dismiss={dismiss}
                    act={submit}
                />
            )}
        </>
    );
    const preview = selected && <Note key={selected.number} row={selected} note={data.note} today={today} />;
    let note = preview;
    if (selected && data.note?.number === selected.number && data.note.can_write) {
        if (editorModule) {
            note = (
                <editorModule.default key={selected.number} note={data.note} space={selected.space} reload={retry} />
            );
        } else if (editorModule === null) {
            note = (
                <>
                    <div className="mx-5">
                        <Message problem>{copy.editorFailed}</Message>
                        <Button variant="link" onClick={() => setEditorModule(undefined)}>
                            {copy.retryCard}
                        </Button>
                    </div>
                    {preview}
                </>
            );
        }
    }
    const workspace = editor?.composing && <Workspace key={editor.key} p={editor} note={preview} />;
    const snoozed = copy.snoozed;
    function renderRows(group: InboxRow[]) {
        return (
            <ol className="p-2.5 max-md:p-2">
                {group.map((row, i) => {
                    const chosen = split && selected === row;
                    const header = row.until && group[i - 1]?.until !== row.until;
                    const multiple = group[i + 1]?.until === row.until;
                    return (
                        <li key={row.number}>
                            {header && (
                                <h3 className="px-3.5 pt-2 pb-1 text-[14px] font-medium text-blue max-md:px-3">
                                    <time dateTime={row.until!}>
                                        {fill(multiple ? copy.returnOn : copy.returnsOn, {
                                            date: day(row.until!, true),
                                        })}
                                    </time>
                                </h3>
                            )}
                            <div
                                data-expanded={chosen ? '' : undefined}
                                className={cn(
                                    'group relative rounded-field',
                                    chosen
                                        ? 'bg-sky pb-4'
                                        : group[i + 1] &&
                                              group[i + 1].until === row.until &&
                                              (!split || group[i + 1] !== selected) &&
                                              'after:absolute after:inset-x-3 after:bottom-0 after:border-b after:border-rule/75',
                                )}
                            >
                                <Button
                                    variant="plain"
                                    aria-disabled={busy}
                                    ref={selected === row ? active : undefined}
                                    aria-current={chosen || undefined}
                                    className={cn(
                                        'w-full bg-transparent px-3.5 pt-5 pb-0 text-left font-normal focus-visible:-outline-offset-3 max-md:px-3',
                                        chosen ? 'cursor-default hover:bg-transparent' : 'pb-5 hover:bg-tint',
                                    )}
                                    onClick={() => {
                                        if (busy) return;
                                        select(row.number);
                                        if (!split) show(row.number);
                                    }}
                                >
                                    {row.until && <span className="sr-only">{day(row.until, true)}</span>}
                                    <RequestText row={row} person={person} today={today} />
                                </Button>
                                {chosen && <div className="pr-3.5 pl-16">{actions}</div>}
                            </div>
                        </li>
                    );
                })}
            </ol>
        );
    }
    return (
        <div
            className="flex min-h-0 flex-1 max-[1090px]:flex-col"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented && reading && !busy) hide();
            }}
        >
            <span role="status" className="sr-only">
                {status}
            </span>
            <section
                className={cn(
                    'flex min-h-0 min-w-0 flex-1 flex-col',
                    selected &&
                        'min-[1090px]:w-[clamp(420px,42%,510px)] min-[1090px]:flex-none min-[1090px]:border-r min-[1090px]:border-rule',
                )}
            >
                <header className="flex min-h-16 items-center border-b border-rule px-6 max-md:min-h-12 max-md:px-5">
                    {reading ? (
                        <Button
                            ref={backButton}
                            variant="ghost"
                            className="-ml-2 gap-2 text-[15px] text-ink"
                            onClick={() => hide()}
                        >
                            <Icon name="back" />
                            {selected.until ? snoozed : copy.inbox}
                        </Button>
                    ) : (
                        title
                    )}
                </header>
                <ReplyStatus state={reply} />
                <div className={cn('flex min-h-0 flex-1 flex-col', reading && 'hidden')}>
                    <h2 className="border-b border-rule">
                        <Button
                            variant="plain"
                            ref={toggle}
                            aria-disabled={busy}
                            aria-expanded={open}
                            aria-controls="later-list"
                            className="min-h-12 w-full gap-2 rounded-none bg-tint px-6 text-[16px] text-deep hover:bg-hover focus-visible:-outline-offset-3 max-md:px-5"
                            onClick={() => {
                                if (busy) return;
                                select(open ? current[0]?.number : later[0]?.number, !open);
                                list.current?.scrollTo(0, 0);
                            }}
                        >
                            <Icon name="clock" />
                            {snoozed}
                            <span className="ml-auto text-[14px] font-normal text-sub">
                                {!open && later[0]?.until && fill(copy.nextReturn, { date: day(later[0].until) })}
                            </span>
                            <Icon
                                name="expand"
                                className={cn('motion-safe:transition-transform', open && 'rotate-180')}
                            />
                        </Button>
                    </h2>
                    <div ref={list} className="flex min-h-0 flex-1 flex-col overflow-y-auto [&>ol]:shrink-0">
                        <div id="later-list" hidden={!open} className="shrink-0 border-b border-rule">
                            {later.length ? (
                                renderRows(later)
                            ) : (
                                <p className="px-6 py-5 text-[15px] text-sub">{copy.emptySnoozed}</p>
                            )}
                        </div>
                        {current.length ? (
                            <>
                                {open && (
                                    <h2 className="px-6 pt-4 text-[16px] font-semibold max-md:px-5">{copy.inboxNow}</h2>
                                )}
                                {renderRows(current)}
                            </>
                        ) : selected ? (
                            <p className="px-6 py-5 text-[15px] text-sub">{copy.noneNow}</p>
                        ) : (
                            children
                        )}
                    </div>
                </div>
                {reading && (
                    <div className="min-h-0 flex-1 overflow-y-auto motion-safe:animate-[dock_180ms_ease-out_both]">
                        <div data-expanded="" className="group border-b border-rule bg-sky px-5 py-5">
                            {selected.until && (
                                <p className="mb-3 text-[15px] font-medium text-deep">
                                    {fill(copy.returnsOn, { date: day(selected.until, true) })}
                                </p>
                            )}
                            <RequestText row={selected} detail person={person} today={today} />
                            {actions}
                        </div>
                        {note}
                    </div>
                )}
            </section>
            {workspace || (split && note)}
        </div>
    );
}
