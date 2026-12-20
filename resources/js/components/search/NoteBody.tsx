import { router } from '@inertiajs/react';
import { Markdown } from '@tiptap/markdown';
import { Editor } from '@tiptap/core';
import { useLayoutEffect, useRef } from 'react';
import { Citations, redrawCitations, titlesOf } from '@/components/notes/citations';
import { noteExtensions } from '@/components/notes/editor';
import { noteText } from '@/components/notes/noteText';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Preview } from './search';

export default function NoteBody({ note }: { note: Pick<Preview, 'citations' | 'body'> }) {
    const { copy } = useLocale();
    const titles = useRef(titlesOf(note.citations));
    const host = useRef<HTMLDivElement>(null);
    const editor = useRef<Editor | null>(null);
    useLayoutEffect(() => {
        const instance = new Editor({
            element: host.current,
            extensions: [
                ...noteExtensions(false, copy),
                Markdown,
                Citations.configure({
                    titles: () => titles.current,
                    untitled: () => copy.untitled,
                    onOpen: (number) => router.visit('/notes/' + number),
                }),
            ],
            editable: false,
            content: note.body,
            contentType: 'markdown',
            editorProps: { attributes: { 'aria-label': copy.noteText, 'aria-readonly': 'true' } },
        });
        editor.current = instance;
        for (const box of instance.view.dom.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
            box.disabled = true;
        return () => instance.destroy();
    }, [copy, note.body]);
    useLayoutEffect(() => {
        titles.current = titlesOf(note.citations);
        if (editor.current) redrawCitations(editor.current.view);
    }, [note.citations]);
    return <div ref={host} className={cn(noteText, '[&_.tiptap]:min-h-0 [&_.tiptap]:text-[17px]')} />;
}
