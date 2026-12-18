import { AgentBadge } from '@/components/notes/Attribution';
import { router } from '@inertiajs/react';
import { useRef, useState } from 'react';
import { dueDate } from '@/components/notes/CardHistory';
import { CardStateIcon } from '@/components/notes/CardStateIcon';
import { saveCard } from '@/components/notes/cards';
import { uuid } from '@/components/notes/saving';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogActions } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { problemOf, reread, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { CardState, NoteRow, ShownSpace } from '@/types';
import { useBoardDrag } from './useBoardDrag';

interface Props {
    space: ShownSpace;
    notes: NoteRow[];
    openNote: (number: number) => void;
    expanded: number[];
    setExpanded: (ids: number[]) => void;
    poll: { polling: boolean; stop: () => void; start: () => void };
}

type CardMove = { kind: 'card'; title: string; number: number; version: number; state: number };
type ColumnMove = { kind: 'column'; title: string; state: number; seen: number[] };
type Move = CardMove | ColumnMove;
type Conflict = {
    kind: 'conflict';
    title: string;
    message: string;
    keep: string;
    retry?: CardMove;
    destination: number;
};

function reordered(ids: number[], from: number, to: number) {
    const order = ids.slice();
    order.splice(ids.indexOf(from), 1);
    order.splice(ids.indexOf(to), 0, from);
    return order;
}

export function Board({ space, notes, openNote, poll, expanded, setExpanded }: Props) {
    const { locale, copy } = useLocale();
    const { states, on_list: editable } = space;
    const [action, setAction] = useState<Move | Conflict | null>(null);
    const pending = !poll.polling;
    const [error, setError] = useState('');
    const [announcement, announce] = useState('');
    const root = useRef<HTMLDivElement>(null);
    const { drag, bindings, start } = useBoardDrag<Move>(move);
    const columns = new Map<number, NoteRow[]>(states.map((s) => [s.id, []]));
    for (const row of notes) if (row.card.value) columns.get(row.card.value.state)?.push(row);
    const name = (id: number) => states.find((s) => s.id === id)![locale];

    function focus(id: number, number?: number) {
        window.requestAnimationFrame(() => {
            const target = number && root.current?.querySelector<HTMLElement>(`[data-card="${number}"] [data-move]`);
            const header = root.current?.querySelector<HTMLElement>(`[data-column="${id}"] header button`);
            const control = target || header;
            control?.focus({ preventScroll: true });
            control?.closest('article,header')?.scrollIntoView({ block: 'nearest', inline: 'center' });
        });
    }

    async function move(item: Move, destination: number) {
        if (pending || !editable || item.state === destination) return;
        const column = item.kind === 'column';
        const stateName = name(destination);
        poll.stop();
        router.cancelAll({ sync: false });
        setAction(null);
        setError('');
        const reply = column
            ? await send<never>(
                  'put',
                  `/spaces/${space.id}/columns`,
                  { seen: item.seen, order: reordered(item.seen, item.state, destination) },
                  {},
                  AbortSignal.timeout(15000),
              )
            : await saveCard(item.number, {
                  change: { kind: 'state', state: destination },
                  seen_card: item.version,
                  request: uuid(),
              });
        if (column) router.clearHistory();
        if (!root.current && window.location.pathname !== `/spaces/${space.id}`) {
            poll.start();
            return;
        }
        const fresh = await reread();
        poll.start();
        if (!root.current) return;
        const result = reply.body;
        if (fresh && !column && result?.conflict) {
            const { value, version } = result.current;
            const latest = result.states.find((s) => s.id === value?.state);
            const finished = latest?.finished;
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
        if (problem) setError(fresh && column && reply.status === 409 ? copy.orderChanged : copy[problem]);
        else
            announce(
                column
                    ? fill(copy.boardReordered, {
                          order: reordered(item.seen, item.state, destination).map(name).join(' → '),
                      })
                    : fill(copy.boardMoved, { title: item.title, state: stateName }),
            );
        focus(column || problem ? item.state : destination, column ? undefined : item.number);
    }

    function close() {
        setAction(null);
        if (action?.kind === 'conflict') {
            const state = action.retry?.state;
            if (state) focus(state, action.retry?.number);
            else document.getElementById('board')?.focus();
        }
    }

    function renderColumn(state: CardState) {
        const id = state.id;
        const rows = columns.get(id)!;
        const hidden = state.finished && !expanded.includes(id);
        const column: ColumnMove = { kind: 'column', title: state[locale], state: id, seen: states.map((s) => s.id) };
        const target = drag?.over === id && drag.item.state !== id;
        return (
            <section
                key={id}
                data-column={id}
                aria-labelledby={`column-${id}`}
                className={cn(
                    'flex min-w-[250px] flex-1 flex-col gap-2 rounded-field bg-tint p-2 max-md:min-w-[77vw]',
                    target && 'bg-sky outline-2 -outline-offset-2 outline-blue',
                    drag?.item.kind === 'column' && drag.item.state === id && 'opacity-50',
                )}
            >
                <header className="flex items-center">
                    <h2
                        id={`column-${id}`}
                        className={cn(
                            'flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 font-semibold',
                            editable && 'cursor-grab select-none',
                        )}
                        onPointerDown={(e) => editable && e.pointerType === 'mouse' && start(e, column)}
                    >
                        <CardStateIcon state={state} />
                        <span className="wrap-anywhere">{state[locale]}</span>
                        <span className="text-[14px] font-normal text-sub">{rows.length}</span>
                    </h2>
                    {editable && (
                        <IconButton
                            icon="more"
                            label={fill(copy.moveColumn, { state: state[locale] })}
                            className="size-10 touch-none hover:bg-hover max-md:size-11"
                            onPointerDown={(e) => start(e, column)}
                            onClick={() => setAction(column)}
                        />
                    )}
                </header>
                {state.finished && rows.length > 0 && (
                    <Button
                        variant="outline"
                        size="sm"
                        className="text-blue"
                        aria-expanded={!hidden}
                        onClick={() => setExpanded(hidden ? [...expanded, id] : expanded.filter((v) => v !== id))}
                    >
                        {hidden ? fill(copy.showFinished, { n: String(rows.length) }) : copy.hideFinished}
                    </Button>
                )}
                {!hidden &&
                    rows.map((row) => {
                        const { assignee, due } = row.card.value!;
                        const title = row.title.trim() || copy.untitled;
                        const card: CardMove = {
                            kind: 'card',
                            title,
                            state: id,
                            number: row.number,
                            version: row.card.version,
                        };
                        return (
                            <article
                                key={row.number}
                                data-card={row.number}
                                className={cn(
                                    'relative rounded-button border border-rule bg-white hover:border-blue',
                                    drag?.item.kind === 'card' && drag.item.number === row.number && 'opacity-50',
                                )}
                            >
                                <button
                                    type="button"
                                    className={cn(
                                        'block w-full rounded-button p-3.5 text-left hover:text-blue',
                                        editable && 'cursor-grab select-none',
                                    )}
                                    onPointerDown={(e) => editable && e.pointerType === 'mouse' && start(e, card)}
                                    onClick={() => openNote(row.number)}
                                >
                                    <span
                                        className={cn(
                                            'block leading-5 font-semibold wrap-anywhere',
                                            editable && 'pr-8',
                                        )}
                                    >
                                        {title}
                                    </span>
                                    <span className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-sub">
                                        <Avatar
                                            name={assignee.name}
                                            className="size-6 text-[11px] max-md:size-6 max-md:text-[11px]"
                                        />
                                        <span className="min-w-0 flex-1 wrap-anywhere">
                                            {assignee.name} <AgentBadge writer={assignee} />
                                            {!row.assignee_has_access && ' · ' + copy.noAccess}
                                        </span>
                                        {due && (
                                            <time className="ml-auto" dateTime={due}>
                                                {dueDate(due, locale)}
                                            </time>
                                        )}
                                    </span>
                                </button>
                                {editable && (
                                    <IconButton
                                        icon="more"
                                        data-move=""
                                        className="absolute top-1 right-1 size-10 touch-none max-md:size-11"
                                        label={fill(copy.moveCard, { title })}
                                        onPointerDown={(e) => start(e, card)}
                                        onClick={() => setAction(card)}
                                    />
                                )}
                            </article>
                        );
                    })}
            </section>
        );
    }

    return (
        <div ref={root} aria-busy={pending} className="flex min-h-0 flex-1 flex-col">
            <span role="status" className="sr-only">
                {announcement}
            </span>
            {error && (
                <Message problem className="mx-6 mb-3 max-md:mx-3">
                    {error}
                </Message>
            )}
            {editable && !notes.some((n) => n.card.value) && (
                <p className="mx-7 mb-3 text-[15px] text-sub max-md:mx-4">{copy.emptyBoard}</p>
            )}
            <div
                {...bindings}
                inert={pending}
                className="mx-6 mb-4 flex min-h-0 flex-1 items-start gap-4 overflow-auto overscroll-contain max-md:mx-3"
            >
                <div className="flex min-h-full w-full shrink-0 gap-4">{states.map(renderColumn)}</div>
            </div>
            {drag && (
                <div
                    aria-hidden
                    className="pointer-events-none fixed top-0 left-0 z-10 max-w-60 truncate rounded-button border border-blue bg-white px-4 py-3 font-semibold shadow-lg"
                    ref={(node) => {
                        if (node)
                            node.style.translate = `${Math.min(drag.x + 10, window.innerWidth - node.offsetWidth - 8)}px ${Math.min(drag.y + 10, window.innerHeight - node.offsetHeight - 8)}px`;
                    }}
                >
                    {drag.item.title}
                </div>
            )}
            {action && editable && (
                <Dialog title={action.title} onClose={close} align="start">
                    {action.kind === 'conflict' && <p role="alert">{action.message}</p>}
                    <DialogActions>
                        {action.kind === 'card' &&
                            states
                                .filter((s) => s.id !== action.state)
                                .map((s) => (
                                    <Button key={s.id} variant="plain" onClick={() => move(action, s.id)}>
                                        <CardStateIcon state={s} />
                                        {fill(copy.moveTo, { state: s[locale] })}
                                    </Button>
                                ))}
                        {action.kind === 'column' &&
                            [-1, 1].map((by) => {
                                const destination = action.seen[action.seen.indexOf(action.state) + by];
                                return (
                                    destination && (
                                        <Button key={by} variant="plain" onClick={() => move(action, destination)}>
                                            {by === 1 ? copy.moveRight : copy.moveLeft}
                                        </Button>
                                    )
                                );
                            })}
                        {action.kind === 'conflict' && (
                            <>
                                <Button variant="primary" onClick={close}>
                                    {action.keep}
                                </Button>
                                {action.retry && (
                                    <Button variant="ghost" onClick={() => move(action.retry!, action.destination)}>
                                        {fill(copy.moveTo, { state: name(action.destination) })}
                                    </Button>
                                )}
                            </>
                        )}
                    </DialogActions>
                </Dialog>
            )}
        </div>
    );
}
