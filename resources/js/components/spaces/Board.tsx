import { NoteTitle } from '@/components/notes/NoteTitle';
import { router, usePage } from '@inertiajs/react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { CardAssignee } from '@/components/notes/CardAssignee';
import { CardStateIcon } from '@/components/notes/CardStateIcon';
import { saveCard, saveColumns, type CardRow } from '@/components/notes/cards';
import { uuid } from '@/components/notes/saving';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogActions } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { problemOf, refresh, reread, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dueDate } from '@/lib/dates';
import { inSpace, useKeptPlace } from '@/lib/keptPlace';
import type { Assignee, CardState, NoteRow, ShownSpace, SharedProps } from '@/types';
import { NewCard, type CardDraft } from './NewCard';
import { useBoardDrag } from './useBoardDrag';

interface Props {
    space: ShownSpace;
    draft: CardDraft | null;
    setDraft: (draft: CardDraft | null) => void;
    cards: CardRow[];
    openNote: (number: number) => void;
    expanded: number[];
    setExpanded: (ids: number[]) => void;
    poll: { polling: boolean; stop: () => void; start: () => void };
}

interface StackProps {
    place: string;
    busy: boolean;
    still: boolean;
    children: ReactNode;
}

type CardMove = {
    kind: 'card';
    movement?: string | null;
    title: string;
    number: number;
    version: number;
    state: number;
};
type ColumnMove = { kind: 'column'; state: number; seen: number[] };
type Move = CardMove | ColumnMove;
type MoveSource = 'drag' | 'control' | 'keyboard';
type Saving = { kind: 'saving'; item: Move; destination: number; index?: number };
type Conflict = {
    kind: 'conflict';
    title: string;
    message: string;
    keep: string;
    retry?: CardMove;
    destination: number;
};

const columnSize = 'w-80 shrink-0 grow snap-start snap-always rounded-field max-md:w-[min(88vw,24rem)]';
const liftedShadow = 'shadow-[0_10px_28px_#17203526,0_2px_6px_#17203514]';

function CardStack({ place, busy, still, children }: StackProps) {
    const list = useRef<HTMLDivElement>(null);
    useKeptPlace(list, place);
    return (
        <div
            ref={list}
            data-cards=""
            className={cn(
                'grid min-h-0 flex-1 auto-rows-max grid-cols-[minmax(0,1fr)] gap-2 p-2 max-md:px-0 max-md:pt-0.5 max-md:pb-1',
                'overflow-x-hidden overflow-y-auto overscroll-y-contain [@media(height<640px)]:overscroll-y-auto',
                '[scrollbar-width:thin] [scrollbar-color:var(--color-edge)_transparent]',
                still && '[overflow-anchor:none]',
            )}
        >
            <div className="contents" inert={busy}>
                {children}
            </div>
        </div>
    );
}

function reordered(ids: number[], from: number, to: number) {
    const order = ids.slice();
    order.splice(ids.indexOf(from), 1);
    order.splice(ids.indexOf(to), 0, from);
    return order;
}

export function Board({ space, draft, setDraft, cards, openNote, poll, expanded, setExpanded }: Props) {
    const { locale, copy } = useLocale();
    const { states, on_list: editable } = space;
    const [action, setAction] = useState<Move | Saving | Conflict | null>(null);
    const viewer = usePage<SharedProps>().props.person;
    const pending = !poll.polling || draft?.status === 'saving';
    const [error, setError] = useState('');
    const [announcement, announce] = useState('');
    const root = useRef<HTMLDivElement>(null);
    const ids = states.map((state) => state.id);
    const lostColumn = draft && !ids.includes(draft.state);
    const { drag, selected, layer, bindings, handle } = useBoardDrag<Move>(
        ids,
        (item, destination, index) => move(item, destination, 'drag', index),
        (item) => focus(item.state, item.kind === 'card' ? item.number : undefined, 'drag'),
    );
    useKeptPlace(bindings.ref, inSpace(space.id, 'board'));
    const preview = drag ?? (action?.kind === 'saving' ? action : null);
    const order =
        preview?.item.kind === 'column' &&
        preview.item.seen.length === ids.length &&
        preview.item.seen.every((id, i) => id === ids[i])
            ? reordered(ids, preview.item.state, preview.destination)
            : ids;
    const columns = new Map<number, CardRow[]>(states.map((s) => [s.id, []]));
    for (const row of cards) columns.get(row.card.value.state)?.push(row);
    for (const rows of columns.values()) rows.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
    const displayed = new Map(columns);
    if (preview?.item.kind === 'card') {
        const { item, destination, index } = preview;
        const source = columns.get(item.state);
        const row = source?.find((row) => row.number === item.number && row.movement === item.movement);
        if (source && row && columns.has(destination) && (index !== undefined || destination !== item.state)) {
            displayed.set(
                item.state,
                source.filter((other) => other !== row),
            );
            const target = displayed.get(destination)!.slice();
            target.splice(index ?? target.length, 0, row);
            displayed.set(destination, target);
        }
    }
    const name = (id: number) => states.find((s) => s.id === id)?.[locale] ?? '';

    function focus(id: number, number?: number, source: MoveSource = 'control') {
        window.requestAnimationFrame(() => {
            const card = number
                ? root.current?.querySelector<HTMLElement>(`[data-card="${number}"]:not([hidden])`)
                : null;
            const target =
                (source !== 'keyboard' && card?.querySelector<HTMLElement>('[data-move]')) ||
                card?.querySelector('button');
            const header = root.current?.querySelector<HTMLElement>(`[data-column="${id}"] header button`);
            const control = target || header;
            control?.focus({ preventScroll: true });
            if (source !== 'drag')
                control?.closest('article,header')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
    }

    function replaceSpaceProps(
        update: (props: Record<string, unknown>) => Record<string, unknown> | null,
    ): Promise<boolean> {
        return new Promise((resolve) => {
            let applied = false;
            router.replace({
                preserveState: true,
                preserveScroll: true,
                props: (props) => {
                    if ((props.space as ShownSpace | undefined)?.id !== space.id) return props;
                    const next = update(props);
                    if (!next) return props;
                    applied = true;
                    return next;
                },
                onFinish: () => resolve(applied),
            });
        });
    }

    function keyboard(event: KeyboardEvent, item: CardMove) {
        if (!event.altKey || !event.key.startsWith('Arrow') || !editable) return;
        event.preventDefault();
        const down = event.key === 'ArrowDown';
        if (down || event.key === 'ArrowUp') {
            const rows = columns.get(item.state)!;
            const index = rows.findIndex((row) => row.number === item.number) + (down ? 1 : -1);
            if (index >= 0 && index < rows.length) void move(item, item.state, 'keyboard', index);
        } else {
            const destination = ids[ids.indexOf(item.state) + (event.key === 'ArrowRight' ? 1 : -1)];
            if (destination !== undefined) void move(item, destination, 'keyboard');
        }
    }

    async function move(item: Move, destination: number, source: MoveSource = 'control', index?: number) {
        if (pending || !editable || !ids.includes(destination)) return;
        const column = item.kind === 'column';
        const rows = columns.get(destination)!;
        if (item.state === destination && (column || index === undefined || rows[index]?.number === item.number)) {
            if (!column) focus(item.state, item.number, source);
            return;
        }
        const hidden =
            states.find((s) => s.id === destination)?.category === 'finished' && !expanded.includes(destination);
        if (hidden) index = undefined;
        const others = column ? [] : rows.filter((row) => row.number !== item.number);
        const placement =
            !column && item.movement && source !== 'control'
                ? {
                      movement: item.movement,
                      gap:
                          index === undefined
                              ? null
                              : {
                                    previous: others[index - 1]?.number ?? null,
                                    next: others[index]?.number ?? null,
                                },
                  }
                : undefined;
        if (!column && item.state === destination && !placement) return;
        const stateName = name(destination);
        poll.stop();
        router.cancelAll({ sync: false });
        setAction({ kind: 'saving', item, destination, index });
        setError('');
        const reply = column
            ? await saveColumns(space.id, item.seen, reordered(item.seen, item.state, destination))
            : await saveCard(item.number, {
                  change: { kind: 'state', state: destination },
                  seen_card: item.version,
                  placement,
                  request: uuid(),
              });
        if (!root.current && window.location.pathname !== `/spaces/${space.id}`) {
            poll.start();
            return;
        }
        const result = reply.body;
        let fresh: boolean;
        if (column && reply.ok) {
            fresh = await replaceSpaceProps((props) => {
                const currentSpace = props.space as ShownSpace;
                const byId = new Map(currentSpace.states.map((s) => [s.id, s]));
                const ordered = reordered(item.seen, item.state, destination)
                    .map((id) => byId.get(id))
                    .filter((s): s is CardState => s !== undefined);
                if (ordered.length !== currentSpace.states.length) return null;
                return { ...props, space: { ...currentSpace, states: ordered } };
            });
            if (!fresh && root.current) fresh = await reread();
        } else if (!column && reply.ok && result?.current && !result.conflict && !result.superseded) {
            const current = result.current;
            const nextStates = result.states;
            const nextIds = new Set(nextStates.map((s) => s.id));
            if (states.some((s) => !nextIds.has(s.id))) {
                fresh = await reread();
            } else {
                fresh = await replaceSpaceProps((props) => {
                    const currentSpace = props.space as ShownSpace;
                    const currentNotes = props.notes as NoteRow[];
                    if (currentSpace.states.some((s) => !nextIds.has(s.id))) return null;
                    const nextAssignee = current.value?.assignee;
                    const positions = new Map(
                        result.order?.map(({ number, movement }, i) => [number, { movement, position: i + 1 }]),
                    );
                    if (
                        result.order &&
                        (positions.size !== others.length + 1 ||
                            others.some((row) => !positions.has(row.number)) ||
                            !positions.has(item.number))
                    )
                        return null;
                    return {
                        ...props,
                        space: { ...currentSpace, states: nextStates },
                        notes: currentNotes.map((row) =>
                            row.number === item.number
                                ? {
                                      ...row,
                                      ...positions.get(row.number),
                                      card: current,
                                      assignee_has_access:
                                          nextAssignee && nextAssignee.id !== row.card.value?.assignee.id
                                              ? currentSpace.assignees.some((a) => a.id === nextAssignee.id)
                                              : row.assignee_has_access,
                                  }
                                : positions.has(row.number)
                                  ? { ...row, ...positions.get(row.number) }
                                  : row,
                        ),
                    };
                });
                if (!fresh && root.current) fresh = await reread();
            }
        } else {
            fresh = await reread();
        }
        flushSync(() => {
            poll.start();
            setAction(null);
        });
        if (!root.current) return;
        if (fresh && !column && !placement && result?.conflict) {
            const { value, version } = result.current;
            const latest = result.states.find((s) => s.id === value?.state);
            const finished = latest?.category === 'finished';
            const message = !latest ? copy.removedCard : finished ? copy.cardDone : copy.movedCard;
            setAction({
                kind: 'conflict',
                title: item.title,
                destination,
                message: fill(message, { name: result.conflict.by.name, state: latest?.[locale] ?? '' }),
                keep: !latest ? copy.keepNote : finished ? copy.keepDone : copy.keepCard,
                retry: value && value.state !== destination ? { ...item, version, state: value.state } : undefined,
            });
            return;
        }
        const problem = problemOf(reply, fresh);
        if (fresh && reply.status === 409 && (column || placement))
            setError(column ? copy.orderChanged : copy.cardOrderChanged);
        else if (problem) setError(copy[problem]);
        else if (!column && placement && index !== undefined)
            announce(fill(copy.boardPlaced, { title: item.title, position: String(index + 1), state: stateName }));
        else
            announce(
                column
                    ? fill(copy.boardReordered, {
                          order: reordered(item.seen, item.state, destination).map(name).join(' → '),
                      })
                    : fill(copy.boardMoved, {
                          title: item.title,
                          state:
                              (result?.current
                                  ? result.states.find((s) => s.id === destination)?.[locale]
                                  : undefined) ?? stateName,
                      }),
            );
        focus(column || problem ? item.state : destination, column ? undefined : item.number, source);
    }

    function startCard(state: number) {
        if (draft) {
            setDraft({ ...draft, state });
            return;
        }
        const assignee = space.assignees.find((p) => p.id === viewer?.id);
        if (assignee) setDraft({ state, title: '', due: null, assignee, request: uuid(), status: 'editing' });
    }

    function closeDraft(state: number, saved = false) {
        flushSync(() => {
            if (saved) poll.start();
            setDraft(null);
        });
        root.current?.querySelector<HTMLElement>(`[data-column="${state}"] [data-add]`)?.focus({ preventScroll: true });
    }

    async function create(draft: CardDraft) {
        if (pending) return;
        poll.stop();
        router.cancelAll({ sync: false });
        setError('');
        setDraft({ ...draft, status: 'saving' });
        const { request, state, assignee, due, title } = draft;
        const reply = await send<{ number: number }>(
            'post',
            `/spaces/${space.id}/notes`,
            {
                request,
                opening: request,
                title: title.trim(),
                body: '',
                tags: [],
                card: { state, assignee: assignee.id, due },
            },
            {},
            AbortSignal.timeout(15000),
        );
        router.clearHistory();
        const fresh =
            (root.current || window.location.pathname === `/spaces/${space.id}`) &&
            (reply.ok && reply.body?.number ? (await refresh(['space', 'notes'])) !== null : await reread());
        if (reply.ok && reply.body?.number) {
            closeDraft(state, true);
            if (fresh) announce(copy.cardCreated);
            else setError(copy.unconfirmed);
        } else {
            poll.start();
            const unknown =
                !reply.status ||
                reply.status >= 500 ||
                reply.status === 408 ||
                reply.status === 404 ||
                reply.ok ||
                draft.status === 'createCardUnknown';
            setDraft({
                ...draft,
                status: unknown ? 'createCardUnknown' : reply.status === 422 ? 'cardInvalid' : 'createCardFailed',
            });
        }
    }

    function close() {
        setAction(null);
        if (action?.kind === 'conflict') {
            const state = action.retry?.state;
            if (state) focus(state, action.retry?.number);
            else document.getElementById('board')?.focus();
        }
    }

    function renderRow(row: CardRow) {
        if (drag?.item.kind !== 'card' || drag.item.number !== row.number) return renderCard(row);
        return (
            <div
                key="placeholder"
                data-gap=""
                aria-hidden
                className="rounded-button border border-dashed border-blue bg-sky"
                ref={(node) => {
                    if (node) node.style.height = drag.box.height + 'px';
                }}
            />
        );
    }

    function renderColumn(state: CardState, floating = false) {
        const id = state.id;
        const rows = displayed.get(id)!;
        const touchSource = lifted?.card.value.state === id ? [renderCard(lifted, 'source')] : [];
        const composing = editable && draft?.state === id;
        const label = fill(copy.newCardIn, { state: state[locale] });
        const finished = state.category === 'finished';
        const hidden = finished && !expanded.includes(id);
        const column: ColumnMove = { kind: 'column', state: id, seen: ids };
        const controls = action?.kind === 'column' && action.state === id;
        const moving = drag?.item.kind === 'column' && drag.item.state === id;
        return (
            <section
                key={id}
                data-column={id}
                aria-labelledby={`column-${id}`}
                className={cn(
                    columnSize,
                    'flex min-h-0 flex-col bg-tint',
                    !moving && !floating && 'max-md:bg-transparent',
                    drag?.item.kind === 'card' && drag.destination === id && 'outline-1 -outline-offset-1 outline-blue',
                    moving && !floating && 'bg-sky outline-1 -outline-offset-1 outline-blue outline-dashed *:invisible',
                    floating && ['h-full w-full max-md:w-full', liftedShadow],
                )}
            >
                <header inert={pending} className="flex flex-wrap items-center px-2 pt-2 max-md:p-0">
                    <h2
                        id={`column-${id}`}
                        className={cn(
                            'flex min-h-9 min-w-0 flex-1 items-center gap-2 px-2 font-semibold max-md:min-h-11 max-md:px-1',
                            editable && 'cursor-grab',
                        )}
                        {...(editable && handle(column))}
                    >
                        <CardStateIcon state={state} />
                        <span className="wrap-anywhere">{state[locale]}</span>
                        <span className="text-[14px] font-normal text-sub">
                            {rows.length + Number(composing && draft.status === 'saving')}
                        </span>
                    </h2>
                    {editable && (
                        <div
                            className="contents"
                            onBlur={(event) => {
                                if (controls && !event.currentTarget.contains(event.relatedTarget)) setAction(null);
                            }}
                            onKeyDown={(event) => {
                                if (event.key === 'Escape' && controls) {
                                    setAction(null);
                                    focus(id);
                                }
                            }}
                        >
                            {ids.length > 1 && (
                                <IconButton
                                    icon="grip"
                                    label={fill(copy.moveColumn, { state: state[locale] })}
                                    aria-expanded={controls}
                                    className="size-[34px] cursor-grab hover:bg-hover aria-expanded:bg-hover max-md:size-11"
                                    {...handle(column)}
                                    onClick={() => setAction(controls ? null : column)}
                                />
                            )}
                            {!finished && !composing && draft?.status !== 'createCardUnknown' && (
                                <IconButton
                                    icon="add"
                                    data-add=""
                                    label={label}
                                    hint
                                    className="size-[30px] hover:bg-selected hover:text-blue focus-visible:bg-selected focus-visible:text-blue max-md:size-11"
                                    onClick={() => startCard(id)}
                                />
                            )}
                            {controls && (
                                <div className="flex w-full justify-end">
                                    {[-1, 1].map((by) => {
                                        const destination = ids[ids.indexOf(id) + by];
                                        return (
                                            destination && (
                                                <IconButton
                                                    key={by}
                                                    icon="back"
                                                    iconClassName={by === 1 ? 'rotate-180' : ''}
                                                    label={by === 1 ? copy.moveRight : copy.moveLeft}
                                                    hint
                                                    className="size-10 hover:bg-hover max-md:size-11"
                                                    onClick={() => move(column, destination)}
                                                />
                                            )
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </header>
                {finished && rows.length > 0 && (
                    <Button
                        variant="link"
                        className={cn(
                            'mt-2 ml-3 self-start',
                            hidden &&
                                drag?.item.kind === 'card' &&
                                drag.destination === id &&
                                'border border-dashed border-blue bg-sky',
                        )}
                        aria-expanded={!hidden}
                        onClick={() => setExpanded(hidden ? [...expanded, id] : expanded.filter((v) => v !== id))}
                    >
                        {hidden ? fill(copy.showFinished, { n: String(rows.length) }) : copy.hideFinished}
                    </Button>
                )}
                <CardStack place={inSpace(space.id, `board/${id}`)} busy={pending} still={drag?.item.kind === 'card'}>
                    {!hidden && rows.map(renderRow).concat(touchSource)}
                    {composing &&
                        (draft.status === 'saving' ? (
                            <article
                                aria-busy="true"
                                className="rounded-button border border-rule bg-raised p-3.5 max-md:px-3 max-md:py-2.5"
                            >
                                {cardContent(draft.title.trim(), draft.assignee, draft.due, false)}
                            </article>
                        ) : (
                            <NewCard
                                label={label}
                                draft={draft}
                                people={space.assignees}
                                change={setDraft}
                                cancel={() => closeDraft(id)}
                                submit={() => void create(draft)}
                            />
                        ))}
                </CardStack>
            </section>
        );
    }

    function cardContent(title: ReactNode, assignee: Assignee, due: string | null, lostAccess: boolean) {
        return (
            <>
                <span className={cn('block leading-5 font-semibold text-pretty wrap-anywhere', editable && 'pr-8')}>
                    {title}
                </span>
                <span className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-sub max-md:mt-2">
                    <CardAssignee assignee={assignee} lostAccess={lostAccess} view="board" />
                    {due && (
                        <time className="ml-auto" dateTime={due}>
                            {dueDate(due, locale)}
                        </time>
                    )}
                </span>
            </>
        );
    }

    function renderCard(row: CardRow, view: 'board' | 'source' | 'floating' = 'board') {
        const { state, assignee, due } = row.card.value;
        const title = row.title.trim() || copy.untitled;
        const picked = editable && selected === row.number;
        const card: CardMove = {
            kind: 'card',
            title: `#${row.number} ${title}`,
            state,
            number: row.number,
            version: row.card.version,
            movement: row.movement,
        };
        return (
            <article
                key={row.number}
                data-card={row.number}
                hidden={view === 'source'}
                className={cn(
                    'relative rounded-button border border-rule bg-raised hover:border-blue',
                    picked && 'border-blue bg-sky',
                    view === 'floating' && ['border-transparent', liftedShadow],
                )}
            >
                <button
                    type="button"
                    className={cn(
                        'block w-full rounded-button p-3.5 text-left hover:text-blue max-md:px-3 max-md:py-2.5 max-md:focus-visible:-outline-offset-2',
                        editable && 'cursor-grab',
                    )}
                    {...(editable && handle(card))}
                    aria-pressed={picked || undefined}
                    onKeyDown={(event) => keyboard(event, card)}
                    aria-keyshortcuts={editable ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight' : undefined}
                    onClick={() => openNote(row.number)}
                >
                    {cardContent(
                        <NoteTitle number={row.number} title={title} />,
                        assignee,
                        due,
                        !row.assignee_has_access,
                    )}
                </button>
                {editable && ids.length > 1 && (
                    <IconButton
                        icon="more"
                        data-move=""
                        className="absolute top-1 right-1 size-10 max-md:top-0 max-md:right-0 max-md:size-11 max-md:focus-visible:-outline-offset-2"
                        label={fill(copy.moveCard, { title: card.title })}
                        {...handle(card)}
                        onClick={() => setAction(card)}
                    />
                )}
            </article>
        );
    }

    const floating = drag?.item;
    const lifted = floating?.kind === 'card' ? cards.find((row) => row.number === floating.number) : null;
    const liftedColumn = floating?.kind === 'column' ? states.find((s) => s.id === floating.state) : null;

    return (
        <div ref={root} aria-busy={pending} className="flex min-h-0 flex-1 flex-col">
            <span role="status" className="sr-only">
                {selected ? copy.tapDestination : announcement}
            </span>
            {error && (
                <Message problem className="mx-6 mb-3 max-md:mx-3">
                    {error}
                </Message>
            )}
            {editable && lostColumn && (
                <div className="mx-6 mb-3 flex flex-wrap items-center gap-2 max-md:mx-3">
                    {draft.status === 'createCardUnknown' ? (
                        <NewCard
                            label={draft.title}
                            draft={draft}
                            people={space.assignees}
                            change={setDraft}
                            cancel={() => closeDraft(draft.state)}
                            submit={() => void create(draft)}
                        />
                    ) : (
                        <>
                            <span className="max-w-full truncate">{draft.title}</span>
                            <span role="status">{copy.chooseState}</span>
                            {states.map((state) => (
                                <Button key={state.id} variant="soft" onClick={() => startCard(state.id)}>
                                    {state[locale]}
                                </Button>
                            ))}
                            <Button variant="ghost" onClick={() => closeDraft(draft.state)}>
                                {copy.cancel}
                            </Button>
                        </>
                    )}
                </div>
            )}
            <div
                {...bindings}
                className={cn(
                    'relative mx-6 mb-4 flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain',
                    'scroll-pl-5 select-none [-webkit-touch-callout:none] max-md:mx-0 max-md:mb-1 max-md:px-3',
                    (!drag || drag.pointer === 'touch') && 'pointer-coarse:snap-x pointer-coarse:snap-mandatory',
                    '[scrollbar-width:thin] [scrollbar-color:var(--color-edge)_transparent]',
                )}
            >
                <div
                    className={cn(
                        'flex min-h-0 w-max min-w-full gap-4 max-md:gap-2',
                        drag && 'cursor-grabbing [&_*]:pointer-events-none',
                    )}
                >
                    {order.map((id) => renderColumn(states.find((state) => state.id === id)!))}
                </div>
            </div>
            <div ref={layer} aria-hidden inert hidden={!drag} className="pointer-events-none fixed top-0 left-0 z-10">
                {lifted && renderCard(lifted, 'floating')}
                {liftedColumn && renderColumn(liftedColumn, true)}
            </div>
            {((action?.kind === 'card' && ids.length > 1) || action?.kind === 'conflict') && editable && (
                <Dialog title={action.title} onClose={close} align="start">
                    {action.kind === 'card' ? (
                        <div className="mt-[23px] grid gap-[5px]">
                            {states
                                .filter((s) => s.id !== action.state)
                                .map((s) => (
                                    <Button key={s.id} variant="plain" onClick={() => move(action, s.id)}>
                                        <CardStateIcon state={s} />
                                        {fill(copy.moveTo, { state: s[locale] })}
                                    </Button>
                                ))}
                        </div>
                    ) : (
                        <>
                            <p role="alert">{action.message}</p>
                            <DialogActions>
                                {action.retry && ids.includes(action.destination) && (
                                    <Button variant="ghost" onClick={() => move(action.retry!, action.destination)}>
                                        {fill(copy.moveTo, { state: name(action.destination) })}
                                    </Button>
                                )}
                                <Button variant="primary" onClick={close}>
                                    {action.keep}
                                </Button>
                            </DialogActions>
                        </>
                    )}
                </Dialog>
            )}
        </div>
    );
}
