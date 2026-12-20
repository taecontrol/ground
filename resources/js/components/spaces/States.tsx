import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CategoryIcon } from '@/components/notes/CardStateIcon';
import { columnCategories, saveState, type SavedState } from '@/components/notes/cards';
import { uuid } from '@/components/notes/saving';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { SegmentedChoice } from '@/components/ui/SegmentedChoice';
import { TextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { problemOf, refresh } from '@/lib/api';
import type { CardState, ShownSpace } from '@/types';

interface EditorProps {
    space: string;
    state?: CardState;
    picker?: boolean;
    onSave: (saved: SavedState) => void;
    onCancel: () => void;
}

export function StateEditor({ space, state, picker, onSave, onCancel }: EditorProps) {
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
            {problem && <Message problem>{problem}</Message>}
            <div className="flex flex-wrap justify-end gap-1">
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

export function States({ space }: { space: ShownSpace }) {
    const { copy, locale } = useLocale();
    const [editing, setEditing] = useState<CardState | 'new' | null>(null);
    const list = useRef<HTMLDivElement>(null);
    function finish(saved?: SavedState) {
        const id = saved?.id ?? (editing === 'new' ? 'new' : editing?.id);
        flushSync(() => setEditing(null));
        list.current?.querySelector<HTMLButtonElement>('[data-state="' + id + '"]')?.focus();
    }
    return (
        <div
            ref={list}
            className="mt-4 max-h-[min(62dvh,500px)] divide-y divide-rule overflow-y-auto overscroll-contain text-left"
        >
            {space.states.map((state) => (
                <div key={state.id} className="py-1">
                    {editing && editing !== 'new' && editing.id === state.id ? (
                        <StateEditor space={space.id} state={editing} onCancel={() => finish()} onSave={finish} />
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
    );
}
