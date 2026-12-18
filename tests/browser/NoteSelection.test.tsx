import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import { expect, onTestFinished, test } from 'vite-plus/test';
import { noteExtensions, replaceText } from '@/components/notes/editor';
import { en } from '@/i18n/en';

test('remote edits around a selection preserve the selected text', () => {
    const editor = new Editor({
        extensions: [...noteExtensions(true, en), Markdown],
        contentType: 'markdown',
        content: 'Billing\n\nNet 30\n\nDue Friday',
    });
    onTestFinished(() => editor.destroy());
    const start = editor.state.doc.firstChild!.nodeSize + 1;
    editor.commands.setTextSelection({ from: start, to: start + 'Net 30'.length });

    replaceText(editor, 'Billing 📅\n\nNet 30\n\nDue Monday');

    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('Net 30');
    expect(editor.getText()).toBe('Billing 📅\n\nNet 30\n\nDue Monday');
});
