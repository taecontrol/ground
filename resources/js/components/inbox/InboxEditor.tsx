import { router } from '@inertiajs/react';
import { useEffect, useRef } from 'react';
import { Byline } from '@/components/notes/Attribution';
import { NoteCard } from '@/components/notes/NoteCard';
import { retrySave } from '@/components/notes/saving';
import { Tags } from '@/components/notes/Tags';
import { useNoteDraft } from '@/components/notes/useNoteDraft';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Reading } from './useInbox';

const field =
    'group/field relative -mx-2 rounded-small px-2 py-1 hover:bg-tint focus-within:bg-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus';
const pencil =
    'pointer-events-none absolute top-2.5 right-2 size-4 text-sub group-hover/field:text-blue group-focus-within/field:invisible';

export default function InboxEditor({ note, space, reload }: { note: Reading; space: string; reload: () => void }) {
    const { copy } = useLocale();
    const header = useRef<HTMLElement>(null);
    const { opening, session, titleInput, bodyInput, menus, last, tags, changeTags, fresh, heard } = useNoteDraft(
        note.space,
        note,
        true,
        (number) => router.visit('/notes/' + number),
    );
    useEffect(() => {
        if (last) reload();
    }, [last, reload]);

    const saving = session?.saving;
    const failed = saving === 'refused' || saving === 'retrying' || saving === 'too_long';
    return (
        <article
            data-note-scroll=""
            aria-label={note.title || copy.untitled}
            className="@container min-w-0 flex-1 wrap-anywhere min-[1090px]:overflow-y-auto"
            onKeyDown={(event) => {
                if (
                    event.key === 'Escape' &&
                    !event.defaultPrevented &&
                    event.target instanceof HTMLElement &&
                    event.target.closest('input, textarea, [contenteditable=true]')
                ) {
                    event.stopPropagation();
                    header.current?.focus();
                }
            }}
        >
            <header
                ref={header}
                tabIndex={-1}
                className={cn(
                    'flex min-h-16 flex-wrap items-center gap-x-3 border-b border-rule px-6 text-[14px] font-medium outline-none in-data-keyed:focus:outline-3 in-data-keyed:focus:-outline-offset-3 in-data-keyed:focus:outline-focus max-[1090px]:min-h-14 max-[1090px]:px-5',
                    failed && 'sticky top-0 z-10 bg-blush',
                )}
            >
                <span className={cn('text-sub', failed && '@max-[580px]:hidden')}>{space}</span>
                <span
                    className={cn(
                        'shrink-0 border-l border-rule pl-3',
                        failed && '@max-[580px]:border-l-0 @max-[580px]:pl-0',
                    )}
                >
                    {fill(copy.noteNumber, { n: String(note.number) })}
                </span>
                {failed ? (
                    <div role="alert" className="ml-auto flex items-center gap-1.5 text-red">
                        <Icon name="error" className="size-4" />
                        {saving === 'too_long'
                            ? copy.saveTooLong
                            : saving === 'refused'
                              ? copy.saveStopped
                              : copy.notSaved}
                        {saving !== 'too_long' && (
                            <Button variant="link" onClick={() => retrySave(opening)}>
                                <Icon name="retry" />
                                {copy.retryCard}
                            </Button>
                        )}
                    </div>
                ) : (
                    <span role="status" className="ml-auto flex items-center gap-1.5 text-sub">
                        {saving === 'pending'
                            ? copy.saving
                            : fresh && heard
                              ? fill(copy.editedBy, { name: heard.by.name })
                              : last && (
                                    <>
                                        <Icon name="check" className="size-4" />
                                        {copy.saved}
                                    </>
                                )}
                    </span>
                )}
                {!!session?.also.length && (
                    <p role="status" className="w-full py-1">
                        {fill(copy.alsoChanged, { names: session.also.map((w) => w.name).join(', ') })}
                    </p>
                )}
            </header>
            <div className="mx-auto max-w-[826px] px-11 pt-7 pb-12 @max-[680px]:px-6 @max-[580px]:px-5 @max-[580px]:pt-5">
                <Byline origin={note.origin} />
                <div
                    className={cn(
                        field,
                        'mt-1 text-[31px] leading-[1.18] font-bold tracking-[-0.025em] @max-[580px]:text-[25px] [&_textarea]:pr-7 [&_textarea]:focus:outline-none',
                    )}
                >
                    {titleInput}
                    <Icon name="pencil" className={pencil} />
                </div>
                <Tags tags={tags} choices={[]} onChange={changeTags} />
                {note.card.value && <NoteCard space={note.space} note={note} inbox={{ opening, reload }} />}
                <div
                    className={cn(
                        field,
                        'mt-4 pr-9 [&_.tiptap]:min-h-[3lh] [&_.tiptap]:outline-none [&>div]:mt-0',
                        !note.card.value && 'border-t border-rule pt-4',
                    )}
                >
                    {bodyInput}
                    <Icon name="pencil" className={pencil} />
                </div>
                {menus}
            </div>
        </article>
    );
}
