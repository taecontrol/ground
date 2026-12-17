import { router } from '@inertiajs/react';
import { EditorContent } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuAction } from '@/components/ui/Menu';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { CitableNote, ShownNote } from '@/types';
import { Byline, EditLine, GuideMark } from './Attribution';
import { CitationPickerMenu, CitedIn } from './CitationMenus';
import { bySpace, learn, pickerStore, type Titles } from './citations';
import { replaceText, useNoteEditor } from './editor';
import { FormatButton, PlusButton, SlashMenu, TableBar } from './EditorMenus';
import { begin, edit, hear, listening, release, resume, useSession, type Basis } from './saving';
import { slashStore } from './slash';
import { Tags } from './Tags';

const noteText = cn(
    '[&_.tiptap]:min-h-[32vh] [&_.tiptap]:text-[16px] [&_.tiptap]:leading-[1.6] [&_.tiptap]:wrap-anywhere [&_.tiptap]:caret-blue [&_.tiptap]:outline-none',
    '[&_.tiptap_p]:text-inherit [&_.tiptap>*+*]:mt-[0.75em] [&_.tiptap>:first-child]:mt-0',
    '[&_.tiptap_:is(h1,h2,h3)]:leading-[1.3] [&_.tiptap_:is(h1,h2,h3)]:font-bold [&_.tiptap_:is(h1,h2,h3)]:tracking-[-0.018em]',
    '[&_.tiptap_h1]:mt-[1.6em] [&_.tiptap_h1]:text-[24px] [&_.tiptap_h2]:mt-[1.5em] [&_.tiptap_h2]:text-[20px] [&_.tiptap_h3]:mt-[1.3em] [&_.tiptap_h3]:text-[17px]',
    '[&_.tiptap_:is(h1,h2,h3)+*]:mt-[0.5em]',
    '[&_.tiptap_li+li]:mt-[0.25em] [&_.tiptap_ol]:list-decimal [&_.tiptap_ol]:pl-[1.4em] [&_.tiptap_ul:not([data-type=taskList])]:list-disc [&_.tiptap_ul:not([data-type=taskList])]:pl-[1.4em]',
    '[&_.tiptap_ul[data-type=taskList]]:pl-[0.1em] [&_.tiptap_ul[data-type=taskList]_li]:flex [&_.tiptap_ul[data-type=taskList]_li]:items-start [&_.tiptap_ul[data-type=taskList]_li]:gap-[0.6em]',
    '[&_.tiptap_ul[data-type=taskList]_li>label]:grid [&_.tiptap_ul[data-type=taskList]_li>label]:min-h-[26px] [&_.tiptap_ul[data-type=taskList]_li>label]:min-w-6 [&_.tiptap_ul[data-type=taskList]_li>label]:flex-none [&_.tiptap_ul[data-type=taskList]_li>label]:cursor-pointer [&_.tiptap_ul[data-type=taskList]_li>label]:place-items-center',
    '[&_.tiptap_ul[data-type=taskList]_input]:size-[17px] [&_.tiptap_ul[data-type=taskList]_input]:min-h-0 [&_.tiptap_ul[data-type=taskList]_input]:min-w-0 [&_.tiptap_ul[data-type=taskList]_input]:cursor-pointer [&_.tiptap_ul[data-type=taskList]_input]:accent-blue',
    '[&_.tiptap_li[data-checked=true]>div]:text-sub [&_.tiptap_li[data-checked=true]>div]:line-through',
    '[&_.tiptap[contenteditable=false]_input]:pointer-events-none',
    '[&_.tableWrapper]:mt-[1em] [&_.tableWrapper]:overflow-x-auto [&_.tableWrapper]:overscroll-x-contain [&_.tiptap[contenteditable=true]_.tableWrapper]:mb-14',
    '[&_.tiptap_table]:w-full [&_.tiptap_table]:border-collapse [&_.tiptap_table]:text-[15px]',
    '[&_.tiptap_:is(th,td)]:min-w-[7em] [&_.tiptap_:is(th,td)]:border [&_.tiptap_:is(th,td)]:border-rule [&_.tiptap_:is(th,td)]:px-[11px] [&_.tiptap_:is(th,td)]:py-[7px] [&_.tiptap_:is(th,td)]:text-left [&_.tiptap_:is(th,td)]:align-top [&_.tiptap_:is(th,td)]:wrap-normal',
    'motion-safe:[&_.tiptap_[data-changed=even]]:animate-[changed_7s_ease-out_both] motion-safe:[&_.tiptap_[data-changed=odd]]:animate-[changed-again_7s_ease-out_both] [&_.tiptap_[data-changed]]:rounded-[6px] [&_.tiptap_[data-changed]]:bg-sky [&_.tiptap_[data-changed]]:shadow-[0_0_0_5px_var(--color-sky)]',
    '[&_.tiptap_.selectedCell]:bg-sky [&_.tiptap_[data-doomed]]:bg-blush [&_.tiptap_[data-doomed]]:text-red [&_.tiptap_th]:bg-tint [&_.tiptap_th]:font-semibold',
    '[&_.tiptap_code]:rounded-[6px] [&_.tiptap_code]:bg-tint [&_.tiptap_code]:px-[0.35em] [&_.tiptap_code]:py-[0.1em] [&_.tiptap_code]:text-[0.9em] [&_.tiptap_strong]:font-bold',
    '[&_.tiptap_a]:text-blue [&_.tiptap_a]:underline [&_.tiptap_blockquote]:border-l-3 [&_.tiptap_blockquote]:border-rule [&_.tiptap_blockquote]:pl-4',
    '[&_.tiptap_p.is-empty]:before:pointer-events-none [&_.tiptap_p.is-empty]:before:float-left [&_.tiptap_p.is-empty]:before:h-0 [&_.tiptap_p.is-empty]:before:text-sub [&_.tiptap_p.is-empty]:before:content-[attr(data-placeholder)]',
    '[&_.tiptap:not(.ProseMirror-focused)_p.is-empty:not(.is-editor-empty)]:before:content-none [&_.tiptap[contenteditable=false]_p.is-empty]:before:content-none',
    '[&_.tiptap_[data-cite]]:cursor-pointer [&_.tiptap_[data-cite]]:rounded-l-[6px] [&_.tiptap_[data-cite]]:bg-sky [&_.tiptap_[data-cite]]:box-decoration-clone [&_.tiptap_[data-cite]]:py-[2px] [&_.tiptap_[data-cite]]:pl-[5px] [&_.tiptap_[data-cite]]:font-mono [&_.tiptap_[data-cite]]:text-[0.88em] [&_.tiptap_[data-cite]]:font-medium [&_.tiptap_[data-cite]]:text-blue [&_.tiptap_[data-cite]]:no-underline',
    '[&_.tiptap_[data-cite-title]]:cursor-pointer [&_.tiptap_[data-cite-title]]:rounded-r-[6px] [&_.tiptap_[data-cite-title]]:bg-sky [&_.tiptap_[data-cite-title]]:box-decoration-clone [&_.tiptap_[data-cite-title]]:py-[2px] [&_.tiptap_[data-cite-title]]:pr-[5px] [&_.tiptap_[data-cite-title]]:pl-[0.4em] [&_.tiptap_[data-cite-title]]:font-semibold [&_.tiptap_[data-cite-title]]:text-deep',
    '[&_.tiptap_:is([data-cite],[data-cite-title]):hover]:bg-hover',
    'in-data-keyed:[&_.tiptap.ProseMirror-focused]:rounded-[10px] in-data-keyed:[&_.tiptap.ProseMirror-focused]:outline-3 in-data-keyed:[&_.tiptap.ProseMirror-focused]:outline-offset-8 in-data-keyed:[&_.tiptap.ProseMirror-focused]:outline-focus',
);

interface Props {
    space: string;
    note: ShownNote | null;
    tagChoices: string[];
    writable: boolean;
    joinPrompt: ReactNode;
    guide: boolean;
    onGuide?: (number: number, on: boolean) => void;
    onOpenNote: (number: number) => void;
    onClose: () => void;
}

async function citable(query: string, signal: AbortSignal, here: string): Promise<CitableNote[]> {
    const reply = await send<CitableNote[]>(
        'get',
        `/citable-notes?q=${encodeURIComponent(query)}`,
        undefined,
        {},
        signal,
    );
    if (!reply.ok || !reply.body) {
        throw new Error('citable notes unavailable');
    }
    return bySpace(reply.body, here);
}

export function NoteReader({
    space,
    note,
    tagChoices,
    writable,
    joinPrompt,
    guide,
    onGuide,
    onOpenNote,
    onClose,
}: Props) {
    const { copy } = useLocale();
    const [start] = useState(() => resume(note));
    const { opening } = start;
    const session = useSession(opening);
    const [titles, setTitles] = useState<Titles>(() => learn(new Map(), note?.citations ?? []));
    const [title, setTitle] = useState(start.text.title);
    const [tags, setTags] = useState(start.text.tags);
    const editor = useNoteEditor({
        markdown: start.text.body,
        stored: session?.acked.body ?? start.text.body,
        editable: writable,
        copy,
        titles,
        onChange: (body) => edit(opening, { body }),
        onOpen: onOpenNote,
        onPick: (picked) => setTitles((known) => new Map(known).set(picked.number, picked.title)),
        search: (query, signal) => citable(query, signal, space),
    });
    const titleField = useRef<HTMLTextAreaElement>(null);
    const header = useRef<HTMLDivElement>(null);
    const number = session?.number ?? note?.number ?? null;
    const last = session?.last;
    const [heard, setHeard] = useState<Basis | null>(null);
    const slashOpen = useSyncExternalStore(slashStore.subscribe, () => slashStore.get().open);
    const picking = useSyncExternalStore(pickerStore.subscribe, () => pickerStore.get().open);
    const [composing, setComposing] = useState(false);
    const hearing = listening(session) && !slashOpen && !picking && !composing;
    const basis = [last, heard, start.basis].reduce<Basis | null>(
        (shown, text) => (text && (!shown || text.text_version > shown.text_version) ? text : shown),
        null,
    );
    const fresh = basis !== null && basis === heard;
    const origin = note?.origin ?? (last && number !== null ? last.by : null);

    useLayoutEffect(() => {
        if (editor) {
            begin(start, space, note?.number ?? null);
        }
    }, [editor, space, note?.number, start]);

    useEffect(() => () => release(opening), [opening]);

    useEffect(() => {
        if (note) {
            setTitles((known) => learn(known, note.citations));
        }
    }, [note]);

    useEffect(() => {
        if (last) {
            setTitles((known) => learn(known, last.citations));
        }
    }, [last]);

    useEffect(() => {
        if (!editor) {
            return;
        }
        const dom = editor.view.dom;
        const starts = () => setComposing(true);
        const ends = () => setComposing(false);
        dom.addEventListener('compositionstart', starts);
        dom.addEventListener('compositionend', ends);
        return () => {
            dom.removeEventListener('compositionstart', starts);
            dom.removeEventListener('compositionend', ends);
        };
    }, [editor]);

    useEffect(() => {
        if (!editor || !note || !hearing || editor.view.composing) {
            return;
        }
        const applied = hear(opening, note, () => replaceText(editor, note.body));
        if (applied) {
            setTitle(note.title);
            setTags(note.tags);
            setHeard(note);
        }
    }, [editor, note, opening, hearing]);

    const shownNumber = useRef(note?.number);
    shownNumber.current = note?.number;

    useEffect(() => {
        if (!last) {
            return;
        }
        const reloadList = () => router.reload({ only: ['notes'], async: true });
        if (shownNumber.current === last.number) {
            reloadList();
            return;
        }
        router.replace({
            url: `/notes/${last.number}`,
            preserveState: true,
            preserveScroll: true,
            props: (props) => ({
                ...props,
                note: {
                    number: last.number,
                    space,
                    title: last.title,
                    body: last.body,
                    tags: last.tags,
                    text_version: last.text_version,
                    origin: last.by,
                    created_at: last.at,
                    by: last.by,
                    at: last.at,
                    can_write: true,
                    citations: last.citations,
                    cited_by: [],
                } satisfies ShownNote,
            }),
            onSuccess: reloadList,
        });
    }, [last, space]);

    useLayoutEffect(() => {
        if (!editor) {
            return;
        }
        const dom = editor.view.dom;
        dom.setAttribute('aria-label', copy.noteText);
        dom.setAttribute('role', 'textbox');
        dom.setAttribute('aria-multiline', 'true');
        dom.setAttribute('aria-readonly', String(!writable));
        for (const box of dom.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
            box.disabled = !writable;
        }
    });

    const startsBlank = useRef(note === null);
    useLayoutEffect(() => {
        (startsBlank.current ? titleField : header).current?.focus({ preventScroll: true });
    }, []);

    const status =
        session?.saving === 'pending' ? copy.saving : session?.saving === 'idle' && session.last ? copy.saved : '';

    return (
        <article
            aria-label={note?.title || copy.newNote}
            className="@container flex min-h-0 min-w-0 flex-1 flex-col motion-safe:animate-[dock_180ms_ease-out_both]"
            onKeyDownCapture={(event) => {
                if (event.key !== 'Escape' || slashStore.get().open || pickerStore.get().open) {
                    return;
                }
                if (!(event.target as HTMLElement).closest('[contenteditable=true]')) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                header.current?.focus({ preventScroll: true });
            }}
            onKeyDown={(event) => {
                if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) {
                    return;
                }
                if ((event.target as HTMLElement).closest('textarea, input')) {
                    header.current?.focus({ preventScroll: true });
                    return;
                }
                onClose();
            }}
        >
            <div
                ref={header}
                tabIndex={-1}
                className="relative z-2 flex min-h-16 flex-none flex-wrap items-center gap-x-2 border-b border-rule px-6 py-2 text-[14px] text-sub outline-none in-data-keyed:focus:outline-3 in-data-keyed:focus:-outline-offset-3 in-data-keyed:focus:outline-focus @max-[580px]:min-h-14 @max-[580px]:gap-x-1 @max-[580px]:px-3 @max-[580px]:py-1"
            >
                <IconButton
                    icon="back"
                    label={copy.notes}
                    hint
                    onClick={onClose}
                    className="size-10 min-[1090px]:hidden"
                />
                <span className="font-semibold text-ink">
                    {number === null ? copy.newNote : fill(copy.noteNumber, { n: String(number) })}
                </span>
                {guide && <GuideMark />}
                <div className="ml-auto flex items-center gap-0.5">
                    <span role="status" className="mr-1 text-[13px]">
                        {status}
                    </span>
                    <CitedIn citers={note?.cited_by ?? []} here={space} onOpen={onOpenNote} />
                    {onGuide && number !== null && (
                        <Menu id="note-menu" label={copy.noteMenu}>
                            {(choose) => (
                                <MenuAction
                                    key={guide ? 'clear' : 'set'}
                                    icon="guide"
                                    onClick={choose(() => onGuide(number, !guide))}
                                >
                                    {guide ? copy.clearGuide : copy.setGuide}
                                </MenuAction>
                            )}
                        </Menu>
                    )}
                    <IconButton
                        icon="close"
                        label={copy.closeNote}
                        hint
                        className="size-10 max-[1090px]:hidden"
                        onClick={onClose}
                    />
                </div>
                {session?.saving !== undefined && session.saving !== 'idle' && session.saving !== 'pending' && (
                    <span role="alert" className="w-full px-1 py-1 text-red">
                        {session.saving === 'retrying'
                            ? copy.saveRetrying
                            : session.saving === 'too_long'
                              ? copy.saveTooLong
                              : copy.saveStopped}
                    </span>
                )}
                {session && session.also.length > 0 && (
                    <span
                        role="status"
                        className="flex w-full items-start gap-1.5 px-1 py-1 text-[14px] leading-snug text-ink"
                    >
                        <Icon name="history" className="mt-px size-4 flex-none text-blue" />
                        <span>
                            {fill(copy.alsoChanged, { names: session.also.map((writer) => writer.name).join(', ') })}
                        </span>
                    </span>
                )}
            </div>
            <div data-note-scroll="" className="min-h-0 flex-1 scroll-pt-20 overflow-y-auto">
                <div className="mx-auto w-full max-w-[826px] px-11 pt-7 pb-24 @max-[680px]:px-6 @max-[580px]:px-5 @max-[580px]:pt-5">
                    {joinPrompt}
                    {origin && <Byline origin={origin} />}
                    <div className="mt-2 mb-2 text-[31px] leading-[1.18] font-bold tracking-[-0.025em] wrap-anywhere @max-[580px]:text-[25px]">
                        {writable ? (
                            <textarea
                                ref={titleField}
                                rows={1}
                                maxLength={200}
                                aria-label={copy.noteTitle}
                                placeholder={copy.untitled}
                                value={title}
                                className="block [field-sizing:content] min-h-[1lh] w-full resize-none overflow-hidden rounded-small tracking-[-0.025em] caret-blue outline-none placeholder:text-sub in-data-keyed:focus:outline-3 in-data-keyed:focus:outline-offset-8 in-data-keyed:focus:outline-focus"
                                onChange={(event) => {
                                    const next = event.target.value.replace(/\p{Cc}+/gu, ' ');
                                    setTitle(next);
                                    edit(opening, { title: next });
                                }}
                                onCompositionStart={() => setComposing(true)}
                                onCompositionEnd={() => setComposing(false)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                        event.preventDefault();
                                        editor?.view.focus();
                                        editor?.commands.focus('start');
                                    }
                                }}
                            />
                        ) : (
                            <h2>{note?.title || copy.untitled}</h2>
                        )}
                    </div>
                    {basis && <EditLine by={basis.by} at={basis.at} edited={basis.text_version > 1} fresh={fresh} />}
                    <Tags
                        tags={tags}
                        choices={tagChoices}
                        onChange={
                            writable
                                ? (next) => {
                                      setTags(next);
                                      edit(opening, { tags: next });
                                  }
                                : undefined
                        }
                    />
                    <span role="status" className="sr-only">
                        {fresh && heard ? fill(copy.editedBy, { name: heard.by.name }) : ''}
                    </span>
                    <EditorContent
                        editor={editor}
                        className={cn('mt-5', noteText, !writable && 'border-t border-rule pt-5')}
                    />
                    {writable && editor && (
                        <>
                            <SlashMenu editor={editor} />
                            <CitationPickerMenu editor={editor} />
                            <PlusButton editor={editor} />
                            <TableBar editor={editor} />
                            <FormatButton editor={editor} />
                        </>
                    )}
                </div>
            </div>
        </article>
    );
}
