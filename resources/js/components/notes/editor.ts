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

interface Range {
    from: number;
    to: number;
}

const changedKey = new PluginKey<DecorationSet>('changed-blocks');

const ChangedBlocks = Extension.create({
    name: 'changedBlocks',
    addProseMirrorPlugins() {
        return [
            new Plugin<DecorationSet>({
                key: changedKey,
                state: {
                    init: () => DecorationSet.empty,
                    apply(tr, set) {
                        const marked = tr.getMeta(changedKey) as Range[] | undefined;
                        if (marked) {
                            return DecorationSet.create(
                                tr.doc,
                                marked.map(({ from, to }) => Decoration.node(from, to, { 'data-changed': '' })),
                            );
                        }
                        if (tr.docChanged && !tr.getMeta('appendedTransaction')) {
                            return DecorationSet.empty;
                        }
                        return set.map(tr.mapping, tr.doc);
                    },
                },
                props: {
                    decorations: (state) => changedKey.getState(state),
                },
            }),
        ];
    },
});

const MOST_BLOCK_PAIRS = 250_000;

function changedRuns(a: Node, b: Node): { a: [number, number]; b: [number, number] }[] {
    const n = a.childCount;
    const m = b.childCount;
    if (n * m > MOST_BLOCK_PAIRS) {
        return [{ a: [0, n], b: [0, m] }];
    }
    const kept = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            kept[i][j] = a.child(i).eq(b.child(j)) ? kept[i + 1][j + 1] + 1 : Math.max(kept[i + 1][j], kept[i][j + 1]);
        }
    }
    const runs: { a: [number, number]; b: [number, number] }[] = [];
    let i = 0;
    let j = 0;
    let fromA = 0;
    let fromB = 0;
    while (i < n || j < m) {
        if (i < n && j < m && a.child(i).eq(b.child(j))) {
            if (fromA < i || fromB < j) {
                runs.push({ a: [fromA, i], b: [fromB, j] });
            }
            i++;
            j++;
            fromA = i;
            fromB = j;
        } else if (j < m && (i === n || kept[i][j + 1] >= kept[i + 1][j])) {
            j++;
        } else {
            i++;
        }
    }
    if (fromA < n || fromB < m) {
        runs.push({ a: [fromA, n], b: [fromB, m] });
    }
    return runs;
}

function offsets(doc: Node): number[] {
    const at = [0];
    doc.forEach((child) => at.push(at[at.length - 1] + child.nodeSize));
    return at;
}

export function replaceText(editor: Editor, markdown: string) {
    const { state } = editor;
    const parsed = editor.markdown?.parse(markdown);
    if (!parsed) {
        return;
    }
    const next = state.schema.nodeFromJSON(parsed);
    const before = offsets(state.doc);
    const after = offsets(next);
    let tr = state.tr;
    const ranges: Range[] = [];
    for (const run of changedRuns(state.doc, next).reverse()) {
        const startA = before[run.a[0]];
        const startB = after[run.b[0]];
        const old = state.doc.slice(startA, before[run.a[1]]).content;
        const now = next.slice(startB, after[run.b[1]]).content;
        const start = old.findDiffStart(now);
        const end = old.findDiffEnd(now);
        if (start === null || end === null) {
            continue;
        }
        const overlap = start - Math.min(end.a, end.b);
        const endA = overlap > 0 ? end.a + overlap : end.a;
        const endB = overlap > 0 ? end.b + overlap : end.b;
        tr.replace(startA + start, startA + endA, next.slice(startB + start, startB + endB));
        ranges.push({ from: startB + start, to: startB + endB });
    }
    if (!tr.doc.eq(next)) {
        tr = state.tr.replaceWith(0, state.doc.content.size, next.content);
        ranges.splice(0, ranges.length, { from: 0, to: next.content.size });
    }
    const marked: Range[] = [];
    for (const { from, to } of ranges) {
        if (from < to) {
            tr.doc.nodesBetween(from, to, (node, pos) => {
                if (node.isTextblock) {
                    marked.push({ from: pos, to: pos + node.nodeSize });
                    return false;
                }
                return true;
            });
        }
    }
    editor.view.dispatch(tr.setMeta(changedKey, marked).setMeta('addToHistory', false).setMeta('preventUpdate', true));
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
                ChangedBlocks,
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
