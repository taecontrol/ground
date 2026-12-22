import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { StateEditor } from '@/components/spaces/States';
import { Button } from '@/components/ui/Button';
import { DateInput } from '@/components/ui/DateInput';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuAction, MenuEntry } from '@/components/ui/Menu';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { refresh } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dueDate } from '@/lib/dates';
import type { Assignee, Card, CardRevision, CardState, CardValues, ShownNote } from '@/types';
import { CardAssignee, assigneeLabel } from './CardAssignee';
import { CardReference, useReferenceEdit } from './CardReference';
import { CardStateIcon } from './CardStateIcon';
import { columnCategories, saveCard, type Change, type Edit, type SavedState } from './cards';
import { flushNote, uuid } from './saving';

type Draft = Omit<CardValues, 'assignee'> & { assignee: Assignee | null };
type Issue = { edit: Edit; conflict: CardRevision | null; error?: 'cardInvalid' | 'cardFailed' | 'saveNoteFirst' };

function confirmed(card: Card, { seen_card, change }: Edit) {
    if (!card.value || card.version !== seen_card + 1) return false;
    switch (change.kind) {
        case 'state':
            return card.value.state === change.state;
        case 'assignee':
            return card.value.assignee.id === change.assignee;
        case 'date':
            return card.value.due === change.due;
        case 'clear_date':
            return card.value.due === null;
        case 'reference':
            return (card.value.external_reference ?? '') === change.external_reference;
        default:
            return false;
    }
}

const value = 'flex items-center gap-2 text-[15px] font-medium text-ink';
const staticValue = 'min-h-10 px-2.5 max-md:min-h-11';

type Option = Assignee | CardState;

function Choice<T extends Option>({
    id,
    label,
    selection,
    lostAccess = false,
    options,
    choose,
    onOpenChange,
    addState,
    extra,
}: {
    id: string;
    label: string;
    selection: T | null;
    lostAccess?: boolean;
    options: T[];
    choose?: (option: T) => void;
    onOpenChange: (open: boolean) => void;
    addState?: { space: string; created: (result: SavedState) => void };
    extra?: ReactNode;
}) {
    const { copy, locale } = useLocale();
    const [adding, setAdding] = useState(false);
    const placeholder = id === 'card-state' ? copy.chooseState : copy.chooseAssignee;
    const name = !selection ? placeholder : 'kind' in selection ? selection.name : selection[locale];
    const category = selection && 'category' in selection && columnCategories(copy)[selection.category];
    const agent = selection && 'kind' in selection && selection.kind === 'agent';

    function render(option: Option | null) {
        if (!option) {
            return (
                <>
                    {id !== 'card-state' && <Icon name="user" className="mx-0.5 size-5 shrink-0 text-blue" />}
                    <span className="text-blue">{placeholder}</span>
                </>
            );
        }
        if ('kind' in option) {
            return (
                <CardAssignee assignee={option} lostAccess={lostAccess && option.id === selection?.id} view="note" />
            );
        }
        return (
            <>
                <CardStateIcon state={option} />
                {option[locale]}
            </>
        );
    }

    return (
        <>
            <dt className="text-sub">{label}</dt>
            <dd className="flex min-w-0 items-center justify-between [&_button]:max-w-full [&>div]:max-w-full [&>div>button]:h-auto [&>div>button]:min-h-10 [&>div>button]:py-2 [&>div>button]:max-md:min-h-11">
                {choose ? (
                    <Menu
                        id={id}
                        floating={addState ? 'bottom-start' : undefined}
                        footer={
                            addState && adding
                                ? (close) => (
                                      <div className="flex-none border-t border-rule">
                                          <StateEditor
                                              space={addState.space}
                                              picker
                                              onCancel={close(() => {})}
                                              onSave={(saved) => close(() => addState.created(saved))()}
                                          />
                                      </div>
                                  )
                                : undefined
                        }
                        onOpenChange={(open) => {
                            if (!open) setAdding(false);
                            onOpenChange(open);
                        }}
                        label={[label, name, category, agent && copy.agentBadge, lostAccess && copy.noAccess]
                            .filter(Boolean)
                            .join(', ')}
                        trigger={
                            <>
                                <span className={cn(value, 'min-w-0 text-left wrap-anywhere')}>
                                    {render(selection)}
                                </span>
                                <Icon name="expand" className="size-4 shrink-0" />
                            </>
                        }
                    >
                        {(close) => (
                            <>
                                <div
                                    className={
                                        addState
                                            ? 'min-h-12 overflow-y-auto overscroll-contain'
                                            : 'max-h-[min(320px,40dvh)] overflow-auto'
                                    }
                                >
                                    {options.map((option) => (
                                        <MenuEntry key={option.id} onClick={close(() => choose(option))}>
                                            <span className={cn(value, 'min-h-7 wrap-anywhere')}>
                                                {render(option)}
                                                {option.id === selection?.id && (
                                                    <Icon name="check" className="ml-auto shrink-0 text-blue" />
                                                )}
                                            </span>
                                        </MenuEntry>
                                    ))}
                                </div>
                                {addState && !adding && (
                                    <div className="flex-none border-t border-rule">
                                        <MenuAction icon="add" onClick={() => setAdding(true)}>
                                            {copy.addState}
                                        </MenuAction>
                                    </div>
                                )}
                            </>
                        )}
                    </Menu>
                ) : (
                    <span className={cn(value, staticValue, 'wrap-anywhere')}>{render(selection)}</span>
                )}
                {extra}
            </dd>
        </>
    );
}

function Due({
    due,
    changeDue,
    onTyping,
}: {
    due: string | null;
    changeDue?: (day: string | null, focus?: boolean) => void;
    onTyping: (active: boolean) => void;
}) {
    const typing = useRef(false);
    const { copy, locale } = useLocale();
    const dateValue = (
        <>
            <Icon name="calendar" className="size-6 text-sub" />
            <span className={cn(!due && 'text-sub')}>{due ? dueDate(due, locale) : copy.noDate}</span>
        </>
    );
    return (
        <>
            <dt className="text-sub">{copy.cardDue}</dt>
            <dd className="flex flex-wrap items-center">
                {changeDue ? (
                    <>
                        <label
                            className={cn(
                                value,
                                staticValue,
                                'relative rounded-button hover:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-focus md:has-focus-visible:outline-3',
                            )}
                        >
                            <DateInput
                                key={due ?? ''}
                                id="card-date"
                                aria-label={copy.cardDue}
                                className="rounded-button px-2.5"
                                defaultValue={due ?? ''}
                                onKeyDown={(e) => {
                                    if (
                                        /^[0-9]$/.test(e.key) ||
                                        ['Backspace', 'Delete', 'ArrowUp', 'ArrowDown'].includes(e.key)
                                    ) {
                                        if (!typing.current) onTyping(true);
                                        typing.current = true;
                                    }
                                    if (e.key === 'Enter' && typing.current) {
                                        e.preventDefault();
                                        e.currentTarget.blur();
                                    }
                                }}
                                onPointerDown={() => {
                                    if (typing.current) onTyping(false);
                                    typing.current = false;
                                }}
                                onBlur={(e) => {
                                    if (!typing.current) return;
                                    typing.current = false;
                                    onTyping(false);
                                    if (e.target.validity.valid) changeDue(e.target.value || null, false);
                                    else e.target.value = due ?? '';
                                }}
                                onChange={(e) => {
                                    if (!typing.current && e.target.validity.valid) changeDue(e.target.value || null);
                                }}
                            />
                            <span aria-hidden className={cn(value, 'pointer-events-none peer-focus-visible:invisible')}>
                                {dateValue}
                                <Icon name="expand" className="size-4 text-sub" />
                            </span>
                        </label>
                        {due && (
                            <IconButton
                                icon="close"
                                iconClassName="size-4"
                                label={copy.clearDate}
                                hint
                                onClick={() => {
                                    flushSync(() => changeDue(null));
                                    document.getElementById('card-date')?.focus();
                                }}
                            />
                        )}
                    </>
                ) : (
                    <span className={cn(value, staticValue)}>{dateValue}</span>
                )}
            </dd>
        </>
    );
}

const who = '[aria-controls="card-who"]';
const status = '[aria-controls="card-state"]';
const create = '#create-card';

type CardNote = Pick<ShownNote, 'number' | 'can_write' | 'card' | 'states' | 'assignees'> & {
    assignee_has_access?: boolean;
};

type Props = { space: string; note: CardNote } & (
    | { history: () => void; inbox?: never }
    | { history?: never; inbox: { opening: string; reload: () => void } }
);

export function NoteCard({ space, note, history, inbox }: Props) {
    const { copy, locale } = useLocale();
    const root = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [reference, setReference] = useReferenceEdit(note.number);
    const [missing, setMissing] = useState(false);
    const [held, setHeld] = useState<Card | null>(null);
    const [local, setLocal] = useState<{ base: CardState[]; states: CardState[] } | null>(null);
    const states = local?.base === note.states ? local.states : note.states;
    const [saved, setSaved] = useState<Card | null>(null);
    const [pending, setPending] = useState<Change | null>(null);
    const [problem, setIssue] = useState<Issue | null>(null);
    if (problem?.error === 'cardFailed' && confirmed(note.card, problem.edit)) setIssue(null);
    const issue = note.can_write ? problem : null;
    const latest = saved && saved.version > note.card.version ? saved : note.card;
    const current = note.can_write && held ? held : latest;
    const card = note.can_write && reference && !current.value ? reference.base : current;
    const data = note.can_write && draft ? draft : card.value;
    const editable = note.can_write && !issue?.conflict;
    const state = (id: number) => states.find((s) => s.id === id);
    const assignees = note.assignees;
    const lostAccess =
        !!data?.assignee &&
        (note.can_write ? !assignees.some((p) => p.id === data.assignee?.id) : !note.assignee_has_access);

    function focus(selector: string | null, action: () => void) {
        const here = root.current;
        const move = here?.contains(document.activeElement) || document.activeElement === document.body;
        flushSync(action);
        if (move && selector) here?.querySelector<HTMLElement>(selector)?.focus();
    }

    function reset(savedChange?: Change) {
        if (
            !savedChange ||
            savedChange.kind === 'reference' ||
            savedChange.kind === 'create' ||
            savedChange.kind === 'remove'
        ) {
            setReference(null);
        }
        setHeld(null);
        setIssue(null);
        setDraft(null);
        setMissing(false);
    }

    async function save(edit: Edit, returnFocus = true) {
        setPending(edit.change);
        setIssue(null);
        const { change } = edit;
        const target =
            change.kind === 'reference'
                ? '#card-reference'
                : change.kind === 'remove'
                  ? create
                  : change.kind === 'assignee'
                    ? who
                    : change.kind === 'date' || change.kind === 'clear_date'
                      ? '#card-date'
                      : status;
        if (inbox && (change.kind === 'assignee' || change.kind === 'state')) {
            const saved = await flushNote(inbox.opening, 'card');
            if (!root.current) return;
            if (!saved) {
                focus('#card-error', () => {
                    setPending(null);
                    setIssue({ edit, conflict: null, error: 'saveNoteFirst' });
                });
                return;
            }
        }
        const reply = await saveCard(note.number, edit);
        const result = reply.body;
        if (!root.current) {
            if (change.kind === 'reference' && !reply.ok) {
                setReference({
                    base: reference?.base ?? card,
                    text: change.external_reference,
                    error: result?.reference_in_use ? copy.referenceTaken : copy.cardFailed,
                });
            }
            return;
        }
        if (result?.reference_in_use && (change.kind === 'reference' || change.kind === 'create')) {
            focus('#card-reference', () => {
                setPending(null);
                setReference({
                    base: reference?.base ?? card,
                    text: change.external_reference ?? '',
                    error: copy.referenceTaken,
                });
            });
        } else if (result?.current && (reply.ok || result.conflict)) {
            focus(result.conflict ? '[aria-describedby="card-conflict"]' : returnFocus ? target : null, () => {
                reset(reply.ok ? change : undefined);
                setPending(null);
                setLocal({ base: note.states, states: result.states });
                if (!result.superseded) setSaved(result.current);
                if (result.conflict) {
                    setHeld(result.current);
                    setIssue({ edit, conflict: result.conflict });
                }
            });
        } else {
            focus('#card-error', () => {
                if (reply.status !== 422 || !draft) reset();
                setPending(null);
                setIssue({ edit, conflict: null, error: reply.status === 422 ? 'cardInvalid' : 'cardFailed' });
            });
        }
        if (inbox) inbox.reload();
        else void refresh(['note', 'space', 'notes']);
    }

    function submit(change: Change, returnFocus = true, base = card) {
        void save({ change, seen_card: base.version, request: uuid() }, returnFocus);
    }

    function changeReference(text: string) {
        if (draft) {
            setDraft({ ...draft, external_reference: text || null });
            setReference(null);
        } else if (reference) {
            submit({ kind: 'reference', external_reference: text }, false, reference.base);
        }
    }

    function changeDue(due: string | null, returnFocus = true) {
        if (!data || due === data.due) return;
        if (draft) setDraft({ ...draft, due });
        else submit(due ? { kind: 'date', due } : { kind: 'clear_date' }, returnFocus);
    }

    function editing(active: boolean) {
        if (!draft) setHeld(active ? latest : null);
    }

    function start() {
        focus(who, () => {
            setHeld(latest);
            const initial =
                states.find((s) => s.id === 1 && s.category === 'pending') ??
                states.find((s) => s.category === 'pending') ??
                states.find((s) => s.category === 'in_progress') ??
                states[0];
            setDraft({ state: initial.id, assignee: null, due: null, external_reference: null });
        });
    }

    function resolve() {
        if (!issue) return;
        if (!card.value) {
            reset();
            start();
            return;
        }
        submit(issue.edit.change);
    }

    const due = data?.due;
    const finished =
        card.value &&
        states.find((s) => s.id === card.value?.state)?.category === 'finished' &&
        issue?.edit.change.kind === 'state';
    const conflict = issue?.conflict;
    const intent = pending ?? issue?.edit.change;
    const available = intent?.kind !== 'state' || !!state(intent.state);
    function applyLabel() {
        if (!card.value) return copy.turnIntoCard;
        if (intent?.kind === 'state') {
            const target = state(intent.state);
            return target ? fill(copy.moveTo, { state: target[locale] }) : copy.chooseState;
        }
        if (intent?.kind === 'remove') return copy.turnIntoNote;
        if (intent?.kind === 'date') return fill(copy.setDue, { date: dueDate(intent.due, locale) });
        if (intent?.kind === 'reference')
            return intent.external_reference
                ? fill(copy.useReference, { reference: intent.external_reference })
                : copy.clearReference;
        if (intent?.kind === 'clear_date') return copy.clearDate;
        if (intent?.kind === 'assignee') {
            const person = assignees.find((p) => p.id === intent.assignee);
            if (person) return fill(copy.assignTo, { name: assigneeLabel(person, copy) });
        }
        return copy.applyCard;
    }
    return (
        <div ref={root} aria-busy={!!pending}>
            {!inbox && !data && !issue && !pending && note.can_write && (
                <Button id="create-card" variant="link" className="mt-2 -ml-2.5 px-2.5" onClick={start}>
                    <Icon name="add" />
                    {copy.turnIntoCard}
                </Button>
            )}
            {(data || issue) && (
                <section aria-label={copy.card} className="mt-3 border-y border-rule py-2 text-[14px]">
                    {inbox && pending && (pending.kind === 'state' || pending.kind === 'assignee') && (
                        <p role="status" className="py-1 text-sub">
                            {applyLabel()} · {copy.saving}
                        </p>
                    )}
                    <div inert={!!pending}>
                        {data && (
                            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-5 max-md:gap-x-2">
                                <Choice
                                    onOpenChange={editing}
                                    id="card-state"
                                    addState={
                                        inbox
                                            ? undefined
                                            : {
                                                  space,
                                                  created: ({ id, states }) => {
                                                      setLocal({ base: note.states, states });
                                                      if (draft) setDraft({ ...draft, state: id });
                                                      else submit({ kind: 'state', state: id });
                                                  },
                                              }
                                    }
                                    label={copy.cardState}
                                    selection={state(data.state) ?? null}
                                    options={states}
                                    choose={
                                        editable
                                            ? ({ id }) =>
                                                  draft
                                                      ? setDraft({ ...draft, state: id })
                                                      : submit({ kind: 'state', state: id })
                                            : undefined
                                    }
                                    extra={
                                        history &&
                                        !draft &&
                                        editable && (
                                            <Menu onOpenChange={editing} id="card-actions" label={copy.cardOptions}>
                                                {(choose) => (
                                                    <>
                                                        <MenuAction icon="history" onClick={choose(history)}>
                                                            {copy.cardHistory}
                                                        </MenuAction>
                                                        <MenuAction
                                                            icon="undo"
                                                            onClick={choose(() => submit({ kind: 'remove' }))}
                                                        >
                                                            {copy.turnIntoNote}
                                                        </MenuAction>
                                                    </>
                                                )}
                                            </Menu>
                                        )
                                    }
                                />
                                <Choice
                                    onOpenChange={editing}
                                    id="card-who"
                                    label={copy.cardAssignee}
                                    selection={data.assignee}
                                    lostAccess={lostAccess}
                                    options={assignees}
                                    choose={
                                        editable
                                            ? (assignee) => {
                                                  setMissing(false);
                                                  if (draft) setDraft({ ...draft, assignee });
                                                  else submit({ kind: 'assignee', assignee: assignee.id });
                                              }
                                            : undefined
                                    }
                                />
                                {missing && (
                                    <dd role="alert" className="col-start-2 pl-2.5 text-red">
                                        {copy.needAssignee}
                                    </dd>
                                )}
                                <Due
                                    onTyping={editing}
                                    due={due ?? null}
                                    changeDue={editable ? changeDue : undefined}
                                />
                                <CardReference
                                    value={data.external_reference}
                                    edit={editable ? reference : null}
                                    onEdit={(next) => setReference(next && { ...next, base: reference?.base ?? card })}
                                    onSave={editable ? changeReference : undefined}
                                />
                            </dl>
                        )}
                        {draft && editable && (
                            <div className="flex flex-wrap items-center gap-1 pt-2 pb-1">
                                <Button
                                    variant="primary"
                                    disabled={!state(draft.state)}
                                    onClick={() => {
                                        if (reference?.error) {
                                            root.current?.querySelector<HTMLInputElement>('#card-reference')?.focus();
                                            return;
                                        }
                                        if (!draft.assignee || lostAccess) {
                                            focus(who, () => setMissing(true));
                                            return;
                                        }
                                        submit({
                                            kind: 'create',
                                            state: draft.state,
                                            assignee: draft.assignee.id,
                                            due: draft.due,
                                            external_reference: draft.external_reference,
                                        });
                                    }}
                                >
                                    {copy.turnIntoCard}
                                </Button>
                                <Button variant="ghost" onClick={() => focus(create, reset)}>
                                    {copy.cancel}
                                </Button>
                            </div>
                        )}
                        {issue &&
                            note.can_write &&
                            (conflict ? (
                                <div className="pt-2 pb-1">
                                    <p id="card-conflict" role="alert" className="mb-2 text-ink">
                                        {fill(
                                            !card.value
                                                ? copy.removedCard
                                                : finished
                                                  ? copy.cardDone
                                                  : copy.changedCard,
                                            { name: conflict.by.name },
                                        )}
                                    </p>
                                    <div className="flex flex-wrap gap-1 wrap-anywhere">
                                        <Button
                                            variant="primary"
                                            aria-describedby="card-conflict"
                                            onClick={() => focus(latest.value ? status : create, reset)}
                                        >
                                            {!card.value ? copy.keepNote : finished ? copy.keepDone : copy.keepCard}
                                        </Button>
                                        {available &&
                                            (!card.value
                                                ? !inbox && intent?.kind !== 'remove'
                                                : intent?.kind !== 'create') && (
                                                <Button
                                                    variant="ghost"
                                                    aria-describedby="card-conflict"
                                                    onClick={resolve}
                                                >
                                                    {applyLabel()}
                                                </Button>
                                            )}
                                    </div>
                                </div>
                            ) : (
                                <div tabIndex={-1} id="card-error">
                                    <Message problem>{copy[issue.error ?? 'cardFailed']}</Message>
                                    {available && issue.error !== 'cardInvalid' && (
                                        <Button onClick={() => void save(issue.edit)}>
                                            {issue.error === 'saveNoteFirst' ? applyLabel() : copy.retryCard}
                                        </Button>
                                    )}
                                    {!draft && (
                                        <Button
                                            variant="ghost"
                                            onClick={() => focus(latest.value ? status : create, reset)}
                                        >
                                            {copy.cancel}
                                        </Button>
                                    )}
                                </div>
                            ))}
                    </div>
                </section>
            )}
        </div>
    );
}
