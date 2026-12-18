import { useLayoutEffect, useRef, useState } from 'react';
import { assigneeLabel } from '@/components/notes/CardAssignee';
import { noteTitle } from '@/components/notes/saving';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { DateInput } from '@/components/ui/DateInput';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { InlineTextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { dueDate } from '@/lib/dates';
import type { Assignee } from '@/types';

export interface CardDraft {
    state: number;
    title: string;
    assignee: Assignee;
    due: string | null;
    request: string;
    status: 'editing' | 'saving' | 'createCardFailed' | 'createCardUnknown' | 'cardInvalid';
}

interface Props {
    label: string;
    draft: CardDraft;
    people: Assignee[];
    change: (draft: CardDraft) => void;
    cancel: () => void;
    submit: () => void;
}

const picker =
    'relative flex min-h-8 min-w-0 items-center gap-1.5 rounded-small px-1.5 hover:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-focus max-md:min-h-11';

export function NewCard({ label, draft, people, change, cancel, submit }: Props) {
    const { copy, locale } = useLocale();
    const input = useRef<HTMLInputElement>(null);
    const [invalid, setInvalid] = useState(false);
    const { title, assignee, due, status } = draft;
    const retry = status === 'createCardUnknown';
    const options = retry ? [assignee] : people;
    const selected = options.find((p) => p.id === assignee.id);
    const selector = useRef<HTMLSelectElement>(null);
    useLayoutEffect(() => {
        input.current?.closest('form')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        input.current?.focus({ preventScroll: true });
    }, []);

    return (
        <form
            aria-label={label}
            className="rounded-button border border-edge bg-white px-3 pt-[9px] pb-2.5 text-[14px] focus-within:border-blue max-md:pb-[5px]"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) cancel();
            }}
            onSubmit={(event) => {
                event.preventDefault();
                if (!title.trim()) {
                    setInvalid(true);
                    input.current?.focus();
                } else if (!selected) {
                    selector.current?.focus();
                } else submit();
            }}
        >
            <InlineTextField
                ref={input}
                aria-label={copy.cardTitle}
                placeholder={copy.cardTitle}
                error={invalid ? copy.needCardTitle : null}
                maxLength={200}
                autoComplete="off"
                readOnly={retry}
                value={title}
                onChange={(e) => {
                    setInvalid(false);
                    change({ ...draft, title: noteTitle(e.target.value), status: 'editing' });
                }}
            />
            <div className="-mx-1.5 mt-1.5 flex flex-wrap items-start justify-between gap-1 text-sub">
                <div className="max-w-full">
                    <label className={cn(picker, 'max-w-full gap-1')}>
                        {selected ? (
                            <Avatar
                                name={selected.name}
                                className="size-6 text-[11px] max-md:size-6 max-md:text-[11px]"
                            />
                        ) : (
                            <Icon name="user" />
                        )}
                        <span aria-hidden className="truncate">
                            {selected ? assigneeLabel(selected, copy) : copy.chooseAssignee}
                        </span>
                        <Icon name="expand" className="size-4" />
                        <select
                            aria-label={copy.cardAssignee}
                            className="absolute inset-0 size-full cursor-pointer opacity-0"
                            value={selected?.id ?? ''}
                            ref={selector}
                            aria-required="true"
                            aria-invalid={!selected}
                            aria-describedby={!selected ? 'assignee-error' : undefined}
                            disabled={retry}
                            onChange={(e) =>
                                change({
                                    ...draft,
                                    assignee: people.find((p) => p.id === Number(e.target.value))!,
                                    status: 'editing',
                                })
                            }
                        >
                            {!selected && (
                                <option disabled value="">
                                    {copy.chooseAssignee}
                                </option>
                            )}
                            {options.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {assigneeLabel(p, copy)}
                                </option>
                            ))}
                        </select>
                    </label>
                    {!selected && (
                        <p id="assignee-error" role="alert" className="ml-1.5 text-red">
                            {copy.needAssignee}
                        </p>
                    )}
                </div>
                <label className={cn(picker, 'w-[116px] justify-end')}>
                    <DateInput
                        aria-label={copy.cardDue}
                        disabled={retry}
                        defaultValue={due ?? ''}
                        onChange={(e) => change({ ...draft, due: e.target.value || null, status: 'editing' })}
                    />
                    <span aria-hidden className="flex items-center gap-1.5 peer-focus-visible:invisible">
                        <Icon name="calendar" className="size-[17px]" />
                        {due ? dueDate(due, locale) : copy.noDate}
                    </span>
                </label>
            </div>
            {selected && status !== 'editing' && status !== 'saving' && (
                <Message problem className="mt-1.5 p-2 text-[14px]">
                    {copy[status]}
                </Message>
            )}
            <div className="mt-[7px] flex flex-wrap gap-1 max-md:mt-0">
                <Button type="submit" variant="soft" size="sm">
                    {retry ? copy.retryCard : copy.createCard}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={cancel}>
                    {copy.cancel}
                </Button>
            </div>
        </form>
    );
}
