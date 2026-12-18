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
