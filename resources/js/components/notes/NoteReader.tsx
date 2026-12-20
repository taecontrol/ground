import { router } from '@inertiajs/react';
import { EditorContent } from '@tiptap/react';
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
    type DragEvent,
    type ReactNode,
} from 'react';
import { NoteInbox } from '@/components/inbox/NoteInbox';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuAction, MenuDivider } from '@/components/ui/Menu';
import { fill, useLocale } from '@/i18n/locale';
import type { Problem } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { SavedNote, ShownNote } from '@/types';
import { Byline, EditLine, GuideMark } from './Attribution';
import { NoteCard } from './NoteCard';
import { CitationPickerMenu, CitedIn } from './CitationMenus';
import { pickerStore, titlesOf, type Titles } from './citations';
import { replaceText, useNoteEditor } from './editor';
import { FormatButton, PlusButton, SlashMenu, TableBar } from './EditorMenus';
import { AddFileButton, DropVeil, FilePicker, FilesMention, FilesSection, useNoteFiles } from './Files';
import {
    begin,
    edit,
    hear,
    listening,
    noteTitle,
    numbered,
    readyForHistory,
    release,
    resume,
    useSession,
    type Basis,
} from './saving';
import { slashStore } from './slash';
import { Tags } from './Tags';
import { noteText } from './noteText';
import { InTrashMark, TrashedBand, type Purging } from './Trash';
import { add, fits } from './uploads';

export { NoteHistory } from './NoteHistory';

interface Props {
    space: string;
    note: ShownNote | null;
    tagChoices: string[];
    writable: boolean;
    joinPrompt: ReactNode;
    guide: boolean;
    onGuide?: (number: number, on: boolean) => void;
    onTrash?: (number: number) => void;
    onRestore?: (number: number) => void;
    onPurge?: (entry: Purging) => void;
    onOpenNote: (number: number) => void;
    onClose: () => void;
    backLabel: string;
    onHistory: (number: number, cards?: boolean) => void;
    onProblem: (problem: Problem | null) => void;
    restored?: SavedNote;
}

export function NoteReader({
    space,
    note,
    tagChoices,
    writable,
    joinPrompt,
    guide,
    onGuide,
    onTrash,
    onRestore,
    onPurge,
    onOpenNote,
    onClose,
    backLabel,
    onHistory,
    onProblem,
    restored,
}: Props) {
    const { copy } = useLocale();
    const [start] = useState(() => resume(note));
    const { opening } = start;
    const session = useSession(opening);
    const [titles, setTitles] = useState<Titles>(() => titlesOf(note?.citations ?? []));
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
    });
    const titleField = useRef<HTMLTextAreaElement>(null);
    const header = useRef<HTMLDivElement>(null);
    const number = session?.number ?? note?.number ?? null;
    const trashed = note?.trashed ?? null;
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
    const attachable = writable && !trashed;
    const { files, uploads, focus, said, arrival } = useNoteFiles(
        number,
        note && note.number === number ? note.files : [],
    );
    const filesId = `note-files-${number}`;
    const picker = useRef<HTMLInputElement>(null);
    const pick = () => picker.current?.click();
    const [dropping, setDropping] = useState(false);
    const hovered = useRef(0);
    const carriesFiles = (event: DragEvent) => attachable && event.dataTransfer.types.includes('Files');

    const [refused, setRefused] = useState<string | null>(null);

    async function attach(list: File[], focus: boolean) {
        const tooLarge = list.find((file) => !fits(file));
        const nothingToSend = tooLarge !== undefined && !list.some(fits);
        setRefused(number === null && nothingToSend ? tooLarge.name : null);
        if (list.length === 0 || (number === null && nothingToSend)) {
            return;
        }
        const target = number ?? (await numbered(opening));
        if (target !== null) {
            add(target, list, focus);
        }
    }

    useLayoutEffect(() => {
        if (editor) {
            begin(start, space, note?.number ?? null);
        }
    }, [editor, space, note?.number, start]);

    useEffect(() => () => release(opening), [opening]);

    useEffect(() => {
        if (note) {
            setTitles(titlesOf(note.citations));
        }
    }, [note]);

    useEffect(() => {
        if (last) {
            setTitles(titlesOf(last.citations));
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
        const reloadList = () => router.reload({ only: ['space', 'notes'], async: true });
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
                    inbox: null,
                    card: { version: 0, value: null },
                    assignees: [],
                    states: [],
                    assignee_has_access: true,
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
                    trashed: null,
                    citations: last.citations,
                    cited_by: [],
                    files: [],
                } satisfies ShownNote,
            }),
            onSuccess: () => router.reload({ only: ['space', 'notes', 'note'], async: true }),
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

    const restoredHere =
        restored && !last && session?.saving === 'idle' && restored.text_version === basis?.text_version;
    const status = restoredHere
        ? copy.versionRestored
        : session?.saving === 'pending'
          ? copy.saving
          : session?.saving === 'idle' && session.last
            ? copy.saved
            : '';

    return (
        <article
            aria-label={note?.title || copy.newNote}
            className="@container flex min-h-0 min-w-0 flex-1 flex-col motion-safe:animate-[dock_180ms_ease-out_both]"
            onDragEnter={(event) => {
                if (carriesFiles(event)) {
                    hovered.current += 1;
                    setDropping(true);
                }
            }}
            onDragOverCapture={(event) => {
                if (carriesFiles(event)) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = 'copy';
                }
            }}
            onDragLeave={() => {
                hovered.current = Math.max(0, hovered.current - 1);
                if (hovered.current === 0) {
                    setDropping(false);
                }
            }}
            onDropCapture={(event) => {
                if (!carriesFiles(event)) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                hovered.current = 0;
                setDropping(false);
                void attach(Array.from(event.dataTransfer.files), false);
            }}
            onPasteCapture={(event) => {
                const pasted = Array.from(event.clipboardData.files);
                if (!attachable || pasted.length === 0 || event.clipboardData.types.includes('text/plain')) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                void attach(pasted, false);
            }}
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
                    label={backLabel}
                    hint
                    onClick={onClose}
                    className="size-10 min-[1090px]:hidden"
                />
                <span className="font-semibold text-ink">
                    {number === null ? copy.newNote : fill(copy.noteNumber, { n: String(number) })}
                </span>
                {guide && !trashed && <GuideMark />}
                {trashed && <InTrashMark />}
                <div className="ml-auto flex items-center gap-0.5">
                    <span role="status" className="mr-1 text-[13px]">
                        {status}
                    </span>
                    <CitedIn citers={note?.cited_by ?? []} here={space} onOpen={onOpenNote} />
                    {number !== null && !trashed && (
                        <Menu id="note-menu" label={copy.noteMenu}>
                            {(choose) => (
                                <>
                                    <MenuAction
                                        icon="history"
                                        onClick={choose(async () => {
                                            if (await readyForHistory(opening)) onHistory(number);
                                        })}
                                    >
                                        {copy.versionHistory}
                                    </MenuAction>
                                    {onGuide && (
                                        <MenuAction
                                            key={guide ? 'clear' : 'set'}
                                            icon="guide"
                                            onClick={choose(() => onGuide(number, !guide))}
                                        >
                                            {guide ? copy.clearGuide : copy.setGuide}
                                        </MenuAction>
                                    )}
                                    {onTrash && <MenuDivider />}
                                    {onTrash && (
                                        <MenuAction icon="trash" onClick={choose(() => onTrash(number))}>
                                            {copy.moveToTrash}
                                        </MenuAction>
                                    )}
                                </>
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
                {restored && !last && restored.also_changed_by.length > 0 && (
                    <span role="status" className="flex w-full items-start gap-1.5 px-1 py-1 text-ink">
                        <Icon name="history" className="mt-px size-4 flex-none text-blue" />
                        {fill(copy.changedDuringRestore, {
                            names: restored.also_changed_by.map((writer) => writer.name).join(', '),
                        })}
                    </span>
                )}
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
                {trashed && note && onRestore && onPurge && (
                    <TrashedBand
                        number={note.number}
                        mover={trashed.by}
                        at={trashed.at}
                        onRestore={() => onRestore(note.number)}
                        onPurge={() => onPurge({ number: note.number, title: note.title })}
                    />
                )}
            </div>
            <div className="relative flex min-h-0 flex-1 flex-col">
                <span role="status" className="sr-only">
                    {said}
                </span>
                <span role="status" className="sr-only">
                    {arrival}
                </span>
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
                                        const next = noteTitle(event.target.value);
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
                        {basis && (
                            <div className="relative pr-14">
                                <EditLine by={basis.by} at={basis.at} edited={basis.text_version > 1} fresh={fresh} />
                                <FilesMention count={files.length} target={filesId} />
                            </div>
                        )}
                        {note?.inbox && (note.can_write || note.inbox.active) && (
                            <NoteInbox
                                key={note.inbox.person + '-' + note.number}
                                note={{
                                    ...note,
                                    text_version: basis?.text_version ?? note.text_version,
                                    body: basis?.body ?? note.body,
                                    tags,
                                    title,
                                }}
                                waiting={!!session && session.saving !== 'idle'}
                                request={note.inbox}
                            />
                        )}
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
                        >
                            {attachable && <AddFileButton onPick={pick} />}
                        </Tags>
                        {refused && number === null && (
                            <p role="alert" className="mt-1 px-2 text-[14px] font-medium text-red">
                                {fill(copy.fileRefused, { name: refused })}
                            </p>
                        )}
                        {note && note.states.length > 0 && (
                            <NoteCard
                                space={space}
                                note={note}
                                history={async () => {
                                    if (await readyForHistory(opening)) onHistory(note.number, true);
                                }}
                            />
                        )}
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
                        {number !== null && (
                            <FilesSection
                                number={number}
                                id={filesId}
                                files={files}
                                uploads={uploads}
                                writable={attachable}
                                focus={focus}
                                onPick={pick}
                                onProblem={onProblem}
                            />
                        )}
                        {attachable && <FilePicker ref={picker} onFiles={(list) => void attach(list, true)} />}
                    </div>
                </div>
                {dropping && <DropVeil />}
            </div>
        </article>
    );
}
