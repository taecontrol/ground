import { Extension } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { TableCell, TableHeader, TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import type { Fragment, Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { selectedRect } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Suggestion from '@tiptap/suggestion';
import { useEffect, useRef } from 'react';
import type { Copy } from '@/i18n/en';
import { blocksFor, slashStore, type Block } from './slash';

export type { Editor };

const blockMarker = /^(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|-(?=-{2,}\s*$)|=+(?=\s*$)|\d{1,9}(?=[.)](?:\s|$)))/;

function literalLine(line: string): string {
    if (/^[ \t]/.test(line)) {
        return `&#${line.charCodeAt(0)};${line.slice(1)}`;
    }

    return line.replace(blockMarker, (marker: string) => (/\d/.test(marker) ? `${marker}\\` : `\\${marker}`));
}

const entity = (run: string) => run.replace(/[ \t]/g, (space) => `&#${space.charCodeAt(0)};`);

function literalCellLine(line: string): string {
    return line.replace(/[ \t]+/g, (run: string, at: number) =>
        at === 0 || at + run.length === line.length || run.startsWith('\t') ? entity(run) : ` ${entity(run.slice(1))}`,
    );
}

const hardBreak = '  \n';

const LiteralParagraph = Paragraph.extend({
    renderMarkdown(node, helpers, context) {
        const rendered = this.parent?.(node, helpers, context) ?? '';
        if (context.parentType === 'table') {
            return rendered.split(hardBreak).map(literalCellLine).join(hardBreak);
        }

        return rendered.split('\n').map(literalLine).join('\n');
    },
});

const InlineCell = TableCell.extend({ content: 'paragraph' });
const InlineHeader = TableHeader.extend({ content: 'paragraph' });

function written(doc: Node): Fragment {
    let content = doc.content;
    while (content.lastChild?.type.name === 'paragraph' && content.lastChild.content.size === 0) {
        content = content.cut(0, content.size - content.lastChild.nodeSize);
    }
    return content;
}

export function inTable(state: EditorState): boolean {
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth--) {
        if ($from.node(depth).type.name === 'table') {
            return true;
        }
    }
    return false;
}

const doomedKey = new PluginKey<DecorationSet>('doomed-cells');

export type Doomed = 'row' | 'column' | 'table' | null;

const DoomedCells = Extension.create({
    name: 'doomedCells',
    addProseMirrorPlugins() {
        return [
            new Plugin<DecorationSet>({
                key: doomedKey,
                state: {
                    init: () => DecorationSet.empty,
                    apply(tr, set) {
                        const marked = tr.getMeta(doomedKey) as { from: number; to: number }[] | undefined;
                        if (marked) {
                            return DecorationSet.create(
                                tr.doc,
                                marked.map(({ from, to }) => Decoration.node(from, to, { 'data-doomed': '' })),
                            );
                        }
                        return tr.docChanged ? DecorationSet.empty : set;
                    },
                },
                props: {
                    decorations: (state) => doomedKey.getState(state),
                },
            }),
        ];
    },
});

export function markDoomed(editor: Editor, doomed: Doomed) {
    const { state } = editor;
    if (!doomed || !inTable(state)) {
        editor.view.dispatch(state.tr.setMeta(doomedKey, []).setMeta('addToHistory', false));
        return;
    }
    const rect = selectedRect(state);
    const { map, tableStart } = rect;
    const area =
        doomed === 'row'
            ? { left: 0, right: map.width, top: rect.top, bottom: rect.bottom }
            : doomed === 'column'
              ? { left: rect.left, right: rect.right, top: 0, bottom: map.height }
              : { left: 0, right: map.width, top: 0, bottom: map.height };
    const marked = map.cellsInRect(area).map((offset) => {
        const from = tableStart + offset;
        return { from, to: from + (state.doc.nodeAt(from)?.nodeSize ?? 0) };
    });
    editor.view.dispatch(state.tr.setMeta(doomedKey, marked).setMeta('addToHistory', false));
}

export function deleteRow(editor: Editor) {
    const { top, bottom, map } = selectedRect(editor.state);
    if (bottom - top >= map.height) {
        editor.chain().focus().deleteTable().run();
        return;
    }
    editor.chain().focus().deleteRow().run();
    if (top === 0) {
        editor.chain().focus().toggleHeaderRow().run();
    }
}

interface Options {
    markdown: string;
    stored: string;
    editable: boolean;
    copy: Copy;
    onChange?: (markdown: string) => void;
}

export function useNoteEditor({ markdown, stored, editable, copy, onChange }: Options): Editor | null {
    const current = useRef({ copy, onChange, stored });
    current.current = { copy, onChange, stored };
    const storedDoc = useRef<{ of: string; doc: Node | null }>({ of: '', doc: null });

    function asWritten(editor: Editor): string {
        const { stored } = current.current;
        if (storedDoc.current.of !== stored) {
            const parsed = editor.markdown?.parse(stored);
            storedDoc.current = { of: stored, doc: parsed ? editor.schema.nodeFromJSON(parsed) : null };
        }
        const { doc } = storedDoc.current;
        return doc && written(editor.state.doc).eq(written(doc)) ? stored : editor.getMarkdown();
    }

    const SlashCommand = Extension.create({
        name: 'slashCommand',
        addProseMirrorPlugins() {
            return [
                Suggestion<Block, Block>({
                    editor: this.editor,
                    char: '/',
                    allowedPrefixes: [' '],
                    allow: ({ state }) => !inTable(state),
                    items: ({ query }) => blocksFor(query, current.current.copy),
                    command: ({ editor, range, props }) => {
                        editor.chain().focus().deleteRange(range).run();
                        props.apply(editor);
                    },
                    render: () => ({
                        onStart: (props) => slashStore.show(props),
                        onUpdate: (props) => slashStore.show(props),
                        onKeyDown: ({ event }) => slashStore.key(event),
                        onExit: () => slashStore.hide(),
                    }),
                }),
                new Plugin({
                    props: {
                        handleKeyDown: (_view, event) => slashStore.keyWhenOpenedByButton(event),
                    },
                }),
            ];
        },
        onBlur() {
            slashStore.hide();
        },
        onSelectionUpdate() {
            if (slashStore.get().byButton) {
                slashStore.hide();
            }
        },
    });

    const editor = useEditor(
        {
            extensions: [
                StarterKit.configure({ paragraph: false, link: { openOnClick: !editable } }),
                LiteralParagraph,
                TaskList,
                TaskItem.configure({
                    nested: true,
                    a11y: {
                        checkboxLabel: (node, checked) =>
                            (checked ? current.current.copy.taskDone : current.current.copy.taskOpen) +
                            node.textContent,
                    },
                }),
                TableKit.configure({
                    table: { resizable: false, allowTableNodeSelection: false },
                    tableCell: false,
                    tableHeader: false,
                }),
                InlineCell,
                InlineHeader,
                Placeholder.configure({
                    placeholder: ({ editor, node }) =>
                        node.type.name !== 'paragraph'
                            ? ''
                            : editor.isEmpty
                              ? current.current.copy.writeHintEmpty
                              : current.current.copy.writeHint,
                    showOnlyCurrent: true,
                    includeChildren: false,
                }),
                Markdown,
                SlashCommand,
                DoomedCells,
            ],
            content: markdown,
            contentType: 'markdown',
            editable,
            immediatelyRender: true,
            shouldRerenderOnTransaction: true,
            editorProps: {
                scrollMargin: { top: 24, bottom: 88, left: 0, right: 0 },
                scrollThreshold: { top: 24, bottom: 88, left: 0, right: 0 },
            },
            onUpdate: ({ editor, transaction }) => {
                if (transaction.docChanged) {
                    current.current.onChange?.(asWritten(editor));
                }
            },
        },
        [],
    );

    useEffect(() => {
        if (editor && editor.isEditable !== editable) {
            editor.setEditable(editable, false);
        }
    }, [editor, editable]);

    return editor;
}
