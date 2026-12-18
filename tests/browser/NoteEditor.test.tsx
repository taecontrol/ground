import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import { expect, onTestFinished, test } from 'vite-plus/test';
import { noteExtensions, replaceText } from '@/components/notes/editor';
import { en } from '@/i18n/en';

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
