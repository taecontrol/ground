import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test } from 'vite-plus/test';
import { Citations, titlesOf } from '@/components/notes/citations';
import { noteExtensions, replaceText } from '@/components/notes/editor';
import { begin, flushBody, flushNote, release, resume, touchBody, useSession } from '@/components/notes/saving';
import { en } from '@/i18n/en';
import { render } from './render';

test('an open note follows a list item converted to a heading by another writer', () => {
    const editor = new Editor({
        extensions: [...noteExtensions(true, en), Markdown],
        contentType: 'markdown',
        content: '- Payment terms',
    });
    onTestFinished(() => editor.destroy());

    replaceText(editor, '## Payment terms');

    expect(editor.view.dom.querySelector('h2')?.textContent).toBe('Payment terms');
    expect(editor.view.dom.querySelector('ul')).toBeNull();
});

test('a remote change from heading to list keeps the cursor in the following paragraph', async () => {
    const element = document.body.appendChild(document.createElement('div'));
    const editor = new Editor({
        element,
        extensions: [...noteExtensions(true, en), Markdown],
        contentType: 'markdown',
        content: 'Intro\n\n## Payment terms\n\nDue Friday',
    });
    onTestFinished(() => {
        editor.destroy();
        element.remove();
    });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.view.focus();

    replaceText(editor, 'Intro\n\n- Payment terms\n\nDue Friday');

    expect(editor.view.dom.querySelector('li')?.textContent).toBe('Payment terms');
    expect(editor.view.hasFocus()).toBe(true);
    document.execCommand('insertText', false, ' at noon');
    await expect.poll(() => editor.state.doc.lastChild?.textContent).toBe('Due Friday at noon');
});

test('incremental citation decorations track edits, code blocks, and deleted paragraphs', () => {
    const element = document.body.appendChild(document.createElement('div'));
    const titles = titlesOf([
        { number: 1, title: 'Roadmap' },
        { number: 2, title: 'Budget' },
    ]);
    const editor = new Editor({
        element,
        extensions: [
            ...noteExtensions(true, en),
            Markdown,
            Citations.configure({
                titles: () => titles,
                untitled: () => en.untitled,
                onOpen: () => {},
            }),
        ],
        contentType: 'markdown',
        content: 'See #1\n\nKeep #2',
    });
    onTestFinished(() => {
        editor.destroy();
        element.remove();
    });

    const labels = () => [...editor.view.dom.querySelectorAll('[data-cite-title]')].map((el) => el.textContent);
    expect(labels()).toEqual(['Roadmap', 'Budget']);

    editor.chain().setTextSelection(2).toggleCodeBlock().run();
    expect(labels()).toEqual(['Budget']);

    editor.chain().setTextSelection(2).toggleCodeBlock().run();
    expect(labels()).toEqual(['Roadmap', 'Budget']);

    const firstEnd = editor.state.doc.firstChild!.nodeSize;
    editor.view.dispatch(editor.state.tr.delete(0, firstEnd));
    expect(labels()).toEqual(['Budget']);

    editor
        .chain()
        .setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 })
        .setCode()
        .run();
    expect(labels()).toEqual([]);

    editor
        .chain()
        .setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 })
        .unsetCode()
        .run();
    expect(labels()).toEqual(['Budget']);
});

test('reverting an unmaterialized body edit lets flushNote succeed immediately', async () => {
    let body = 'Initial';
    const start = resume({
        number: 9998,
        title: 'Title',
        body: 'Initial',
        tags: [],
        by: { name: 'Ana', kind: 'person', client: 'web' },
        at: '2026-12-20T12:00:00Z',
        text_version: 1,
        citations: [],
    });
    begin(start, 'space-1', 9998);
    onTestFinished(() => release(start.opening));

    body = 'Initialx';
    touchBody(start.opening, () => body);
    body = 'Initial';
    touchBody(start.opening, () => body);

    expect(await flushNote(start.opening, 'history')).toBe(true);
});

test('deferred body edits flush cleanly without reading markdown on every keystroke', () => {
    let reads = 0;
    let body = 'Initial';
    const start = resume({
        number: 9999,
        title: 'Title',
        body: 'Initial',
        tags: [],
        by: { name: 'Ana', kind: 'person', client: 'web' },
        at: '2026-12-20T12:00:00Z',
        text_version: 1,
        citations: [],
    });
    begin(start, 'space-1', 9999);
    onTestFinished(() => release(start.opening));

    function Probe() {
        const session = useSession(start.opening);
        return <output>{session?.draft.body}</output>;
    }
    const { container } = render(<Probe />);

    body = 'First draft';
    touchBody(start.opening, () => {
        reads += 1;
        return body;
    });
    body = 'Second draft';
    touchBody(start.opening, () => {
        reads += 1;
        return body;
    });

    expect(reads).toBe(0);
    flushSync(() => flushBody(start.opening));
    expect(reads).toBe(1);
    expect(container.querySelector('output')?.textContent).toBe('Second draft');
});
