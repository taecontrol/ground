import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CategoryIcon } from '@/components/notes/CardStateIcon';
import { columnCategories, saveState, type SavedState } from '@/components/notes/cards';
import { uuid } from '@/components/notes/saving';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ChoiceRow } from '@/components/ui/Row';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { SegmentedChoice } from '@/components/ui/SegmentedChoice';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { problemOf, refresh } from '@/lib/api';
import type { CardCounts, CardState, ShownSpace } from '@/types';

interface EditorProps {
    space: string;
    state?: CardState;
    picker?: boolean;
    onDelete?: () => void;
    last?: boolean;
    onSave: (saved: SavedState) => void;
    onCancel: () => void;
}

export function StateEditor({ space, state, picker, onDelete, last, onSave, onCancel }: EditorProps) {
    const { copy, locale } = useLocale();
    const [request] = useState(uuid);
    const [name, setName] = useState(state?.[locale] ?? '');
    const [category, setCategory] = useState<CardState['category']>(state?.category ?? 'pending');
    const [error, setError] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    const [pending, setPending] = useState(false);
    const editor = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const input = editor.current?.querySelector('input');
        input?.focus({ preventScroll: true });
        input?.select();
        if (!picker) editor.current?.scrollIntoView({ block: 'nearest' });
    }, [picker]);

    async function save() {
        if (pending) return;
        const label = name.trim();
        if (!label) {
            setError(copy.stateNameRequired);
            editor.current?.querySelector('input')?.focus();
            return;
        }
        setPending(true);
        setProblem('');
        const reply = await saveState(
            space,
            state
                ? { kind: 'edit', seen: state, name: label === state[locale] ? null : label, category }
                : { kind: 'add', request, name: label, category },
        );
        if (!editor.current) return;
        const fresh = await refresh<{ space: ShownSpace }>(['note', 'space', 'notes']);
        if (!editor.current) return;
        if (reply.ok && reply.body && (picker || fresh)) {
            onSave(reply.body);
            return;
        }
        flushSync(() => setPending(false));
        if (reply.status === 422) setError(copy.invalidStateName);
        else setProblem(reply.status === 409 ? copy.stateChanged : copy[problemOf(reply, !!fresh) ?? 'unconfirmed']);
        editor.current.querySelector('input')?.focus();
    }

    return (
        <div
            ref={editor}
            aria-busy={pending}
            inert={pending}
            className="flex flex-col gap-3 px-[10px] py-3 text-left text-[15px]"
        >
            <TextField
                name="state-name"
                label={copy.stateName}
                autoComplete="off"
                maxLength={80}
                value={name}
                error={error}
                onChange={(value) => {
                    setName(value);
                    setError(null);
                }}
                onSubmit={save}
            />
            <SegmentedChoice
                label={copy.stateCategory}
                options={columnCategories(copy)}
                icon={(value) => <CategoryIcon category={value} />}
                value={category}
                disabled={pending}
                onChange={setCategory}
                onSubmit={save}
            />
            {last && <p id="keep-state">{copy.lastState}</p>}
            {problem && <Message problem>{problem}</Message>}
            <div className="flex flex-wrap justify-end gap-1">
                {state && onDelete && (
                    <Button
                        data-delete
                        variant="ghost"
                        className="mr-auto text-red hover:bg-blush disabled:text-sub"
                        disabled={last}
                        aria-label={fill(copy.deleteNamedState, { name: state[locale] })}
                        aria-describedby={last ? 'keep-state' : undefined}
                        onClick={onDelete}
                    >
                        {copy.deleteAction}
                    </Button>
                )}
                <Button variant="ghost" onClick={onCancel}>
                    {copy.cancel}
                </Button>
                <Button variant="primary" onClick={save}>
                    {state ? copy.save : picker ? copy.createAndUse : copy.add}
                </Button>
            </div>
        </div>
    );
}

type Review = { source: CardState; options: CardState[]; counts: CardCounts };

interface Props {
    space: Pick<ShownSpace, 'id' | 'states' | 'state_counts'>;
    onBack: () => void;
    onClose: () => void;
}

export function States({ space, onBack, onClose }: Props) {
    const { copy, locale } = useLocale();
    const [editing, setEditing] = useState<CardState | 'new' | null>(null);
    const [review, setReview] = useState<Review | null>(null);
    const [pending, setPending] = useState(false);
    const [problem, setProblem] = useState('');
    const list = useRef<HTMLDivElement>(null);
    function finish(saved?: SavedState) {
        const id = saved?.id ?? (editing === 'new' ? 'new' : editing?.id);
        flushSync(() => {
            setEditing(null);
            setProblem('');
        });
        list.current?.querySelector<HTMLButtonElement>('[data-state="' + id + '"]')?.focus();
    }

    function cancelDeletion() {
        if (pending) return;
        flushSync(() => setReview(null));
        list.current?.querySelector<HTMLButtonElement>('[data-delete]')?.focus();
    }

    async function remove(destination: CardState | null) {
        if (!review || pending) return;
        setPending(true);
        const reply = await saveState(space.id, {
            kind: 'delete',
            seen: review.source,
            counts: review.counts,
            destination,
        });
        if (!list.current) return;
        const fresh = await refresh<{ space: ShownSpace }>(['space', 'notes']);
        if (!list.current) return;
        const remaining = fresh?.space?.states;
        const gone = remaining && !remaining.some((s) => s.id === review.source.id);
        const issue = problemOf(reply, !!remaining);
        const changed = reply.status === 409 || reply.status === 422;
        flushSync(() => {
            setPending(false);
            setReview(null);
            if (gone) setEditing(null);
            if (!gone) setProblem(changed && remaining ? copy.reviewStates : copy[issue ?? 'unconfirmed']);
            else if (!reply.ok && (destination || changed)) setProblem(copy.checkStateHistory);
            else setProblem('');
        });
        if (gone && !reply.ok) return;
        const next = remaining?.find((s) => s.id === destination?.id) ?? remaining?.[0];
        list.current?.querySelector<HTMLButtonElement>(gone ? `[data-state="${next?.id}"]` : '[data-delete]')?.focus();
    }

    return (
        <Dialog
            title={review ? fill(copy.deleteStateTitle, { name: review.source[locale] }) : copy.states}
            align="start"
            width="form"
            onBack={review ? cancelDeletion : onBack}
            onClose={review ? cancelDeletion : onClose}
        >
            {problem && !review && (
                <Message problem className="mt-3">
                    {problem}
                </Message>
            )}
            <div
                hidden={!!review}
                ref={list}
                className="mt-4 max-h-[min(62dvh,500px)] divide-y divide-rule overflow-y-auto overscroll-contain text-left"
            >
                {space.states.map((state) => (
                    <div key={state.id} className="py-1">
                        {editing && editing !== 'new' && editing.id === state.id ? (
                            <StateEditor
                                space={space.id}
                                state={editing}
                                onCancel={() => finish()}
                                onSave={finish}
                                last={space.states.length === 1}
                                onDelete={
                                    space.state_counts &&
                                    (() => {
                                        setProblem('');
                                        setReview({
                                            source: state,
                                            options: space.states.filter((s) => s.id !== editing.id),
                                            counts: space.state_counts?.[editing.id] ?? { active: 0, trash: 0 },
                                        });
                                    })
                                }
                            />
                        ) : (
                            <Button
                                data-state={state.id}
                                variant="plain"
                                className="min-h-12 w-full gap-2 px-2.5 text-left text-[16px] font-medium focus-visible:-outline-offset-3"
                                onClick={() => setEditing(state)}
                            >
                                <CategoryIcon category={state.category} />
                                <span className="min-w-0 wrap-anywhere">{state[locale]}</span>
                                <span className="ml-auto flex-none pl-2 text-[14px] font-normal whitespace-nowrap text-sub">
                                    {columnCategories(copy)[state.category]}
                                </span>
                                <Icon name="pencil" className="size-[18px] flex-none text-sub" />
                            </Button>
                        )}
                    </div>
                ))}
                {editing === 'new' ? (
                    <StateEditor space={space.id} onCancel={() => finish()} onSave={finish} />
                ) : (
                    <Button
                        data-state="new"
                        variant="link"
                        className="w-full justify-start gap-2 px-2.5 focus-visible:-outline-offset-3"
                        onClick={() => setEditing('new')}
                    >
                        <Icon name="add" />
                        {copy.addState}
                    </Button>
                )}
            </div>
            {review && <DeleteState review={review} pending={pending} cancel={cancelDeletion} remove={remove} />}
        </Dialog>
    );
}

function DeleteState({
    review,
    pending,
    remove,
    cancel,
}: {
    review: Review;
    pending: boolean;
    remove: (destination: CardState | null) => void;
    cancel: () => void;
}) {
    const { copy, locale } = useLocale();
    const [destination, choose] = useState<CardState | null>(null);
    const {
        source,
        options,
        counts: { active, trash },
    } = review;
    const total = active + trash;
    const finishes = source.category !== 'finished' && destination?.category === 'finished';
    const board = active === 1 ? copy.oneOnBoard : fill(copy.manyOnBoard, { n: String(active) });
    return (
        <div
            aria-busy={pending}
            inert={pending}
            className="mt-5 flex flex-col gap-4 text-left text-[15px] motion-safe:animate-[dock_160ms_ease-out_both]"
        >
            {total ? (
                <fieldset className="min-w-0">
                    <legend className="mb-2 font-semibold">
                        {total === 1 ? copy.moveOneCard : fill(copy.moveCards, { n: String(total) })}
                    </legend>
                    <div className="max-h-[min(40dvh,320px)] space-y-1.5 overflow-y-auto overscroll-contain">
                        {options.map((state) => (
                            <ChoiceRow
                                key={state.id}
                                name="destination"
                                value={state.id}
                                checked={destination?.id === state.id}
                                onChange={() => choose(state)}
                            >
                                <CategoryIcon category={state.category} />
                                <span className="min-w-0 wrap-anywhere">{state[locale]}</span>
                                <span className="ml-auto flex-none pl-2 text-[14px] font-normal whitespace-nowrap text-sub">
                                    {columnCategories(copy)[state.category]}
                                </span>
                            </ChoiceRow>
                        ))}
                    </div>
                </fieldset>
            ) : (
                <p>{copy.noStateCards}</p>
            )}
            {trash > 0 && (
                <p>
                    {active > 0 && board}
                    {trash === 1
                        ? fill(copy.oneStaysInTrash, { who: active ? '1' : copy.theCard })
                        : fill(copy.manyStayInTrash, { who: active ? String(trash) : copy.theCards })}
                </p>
            )}
            <div role="status" className="empty:hidden">
                {finishes && copy.finishStateCards}
            </div>
            <div className="flex flex-wrap justify-end gap-1">
                <Button variant="ghost" onClick={cancel}>
                    {copy.cancel}
                </Button>
                <Button
                    variant="danger"
                    disabled={total > 0 && !destination}
                    className="disabled:cursor-not-allowed disabled:bg-hover disabled:text-sub disabled:hover:brightness-100"
                    onClick={() => remove(destination)}
                >
                    {total ? copy.moveAndDelete : copy.deleteState}
                </Button>
            </div>
        </div>
    );
}
