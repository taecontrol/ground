import { EditorContent } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { CitationPickerMenu } from './CitationMenus';
import { pickerStore, titlesOf, type Titles } from './citations';
import { replaceText, useNoteEditor } from './editor';
import { FormatButton, PlusButton, SlashMenu, TableBar } from './EditorMenus';
import {
    begin,
    edit,
    flushBody,
    hear,
    listening,
    noteTitle,
    release,
    resume,
    touchBody,
    useSession,
    type Basis,
    type NoteText,
} from './saving';
import { slashStore } from './slash';
import { noteText } from './noteText';

export function useNoteDraft(
    space: string,
    note: NoteText | null,
    writable: boolean,
    onOpenNote: (number: number) => void,
) {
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
        onChange: (read) => touchBody(opening, read),
        onOpen: onOpenNote,
    });
    const header = useRef<HTMLDivElement>(null);
    const titleField = useRef<HTMLTextAreaElement>(null);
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
    useLayoutEffect(() => {
        if (editor) {
            begin(start, space, note?.number ?? null);
        }
    }, [editor, space, note?.number, start]);

    useLayoutEffect(() => () => flushBody(opening), [opening]);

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
    }, [editor, copy.noteText, writable]);

    function changeTags(next: string[]) {
        setTags(next);
        edit(opening, { tags: next });
    }
    const titleInput = (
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
    );
    const bodyInput = (
        <EditorContent
            editor={editor}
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
            className={cn('mt-5', noteText, !writable && 'border-t border-rule pt-5')}
        />
    );
    const menus = (
        <>
            {writable && editor && (
                <>
                    <SlashMenu editor={editor} />
                    <CitationPickerMenu editor={editor} />
                    <PlusButton editor={editor} />
                    <TableBar editor={editor} />
                    <FormatButton editor={editor} />
                </>
            )}
        </>
    );
    return {
        opening,
        session,
        number,
        last,
        basis,
        fresh,
        heard,
        title,
        tags,
        titleField,
        header,
        changeTags,
        titleInput,
        bodyInput,
        menus,
    };
}
