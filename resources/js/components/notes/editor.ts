import { Extension } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { TableCell, TableHeader, TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import type { Fragment, Node } from '@tiptap/pm/model';
import { EditorState, Plugin, PluginKey, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state';
import { selectedRect } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Suggestion from '@tiptap/suggestion';
import { useEffect, useRef } from 'react';
import type { Copy } from '@/i18n/en';
import type { CitableNote } from '@/types';
import { CitationPicker, Citations, redrawCitations, type Titles } from './citations';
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

interface Changed {
    set: DecorationSet;
    turn: number;
}

const changedKey = new PluginKey<Changed>('changed-blocks');

const ChangedBlocks = Extension.create({
    name: 'changedBlocks',
    addProseMirrorPlugins() {
        return [
            new Plugin<Changed>({
                key: changedKey,
                state: {
                    init: () => ({ set: DecorationSet.empty, turn: 0 }),
                    apply(tr, changed) {
                        const marked = tr.getMeta(changedKey) as { ranges: Range[]; turn: number } | undefined;
                        if (marked) {
                            const turn = marked.turn % 2 ? 'odd' : 'even';
                            return {
                                turn: marked.turn,
                                set: DecorationSet.create(
                                    tr.doc,
                                    marked.ranges.map(({ from, to }) =>
                                        Decoration.node(from, to, { 'data-changed': turn }),
                                    ),
                                ),
                            };
                        }
                        if (tr.docChanged && !tr.getMeta('appendedTransaction')) {
                            return { ...changed, set: DecorationSet.empty };
                        }
                        return { ...changed, set: changed.set.map(tr.mapping, tr.doc) };
                    },
                },
                props: {
                    decorations: (state) => changedKey.getState(state)?.set,
                },
            }),
        ];
    },
});

interface Tokens {
    keys: string[];
    at: number[];
}

function tokens(fragment: Fragment, into: Tokens = { keys: [], at: [0] }): Tokens {
    const push = (key: string, size: number) => {
        into.keys.push(key);
        into.at.push(into.at[into.at.length - 1] + size);
    };
    fragment.forEach((node) => {
        if (node.isText) {
            const marks = JSON.stringify(node.marks);
            const text = node.text ?? '';
            for (let at = 0; at < text.length; at++) {
                push(text[at] + marks, 1);
            }
        } else if (node.isLeaf) {
            push(JSON.stringify(node), 1);
        } else {
            push(`<${node.type.name}${JSON.stringify(node.attrs)}${JSON.stringify(node.marks)}`, 1);
            tokens(node.content, into);
            push(`>${node.type.name}`, 1);
        }
    });
    return into;
}

interface Hunk {
    a: [number, number];
    b: [number, number];
}

const MOST_EDITS = 1500;

function hunks(a: string[], b: string[]): Hunk[] {
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
        start++;
    }
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const n = endA - start;
    const m = endB - start;
    if (n === 0 && m === 0) {
        return [];
    }
    const limit = Math.min(n + m, MOST_EDITS);
    const mid = limit + 1;
    const reach = new Int32Array(2 * limit + 3);
    const trace: Int32Array[] = [];
    let found = -1;
    for (let d = 0; d <= limit && found < 0; d++) {
        trace.push(reach.slice(mid - d, mid + d + 1));
        for (let k = -d; k <= d; k += 2) {
            let x =
                k === -d || (k !== d && reach[mid + k - 1] < reach[mid + k + 1])
                    ? reach[mid + k + 1]
                    : reach[mid + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && a[start + x] === b[start + y]) {
                x++;
                y++;
            }
            reach[mid + k] = x;
            if (x >= n && y >= m) {
                found = d;
                break;
            }
        }
    }
    if (found < 0) {
        return [{ a: [start, endA], b: [start, endB] }];
    }
    const kept: [number, number, number][] = [];
    let x = n;
    let y = m;
    for (let d = found; d >= 0; d--) {
        const before = trace[d];
        const k = x - y;
        const from = k === -d || (k !== d && before[d + k - 1] < before[d + k + 1]) ? k + 1 : k - 1;
        const fromX = d === 0 ? 0 : before[d + from];
        const fromY = d === 0 ? 0 : fromX - from;
        let run = 0;
        while (x > fromX && y > fromY) {
            x--;
            y--;
            run++;
        }
        if (run > 0) {
            kept.push([x, y, run]);
        }
        x = fromX;
        y = fromY;
    }
    kept.reverse();
    const changes: Hunk[] = [];
    let atA = 0;
    let atB = 0;
    for (const [keptA, keptB, run] of [...kept, [n, m, 0] as [number, number, number]]) {
        if (atA < keptA || atB < keptB) {
            changes.push({ a: [start + atA, start + keptA], b: [start + atB, start + keptB] });
        }
        atA = keptA + run;
        atB = keptB + run;
    }
    return changes;
}

function keptSelection(tr: Transaction, selection: Selection): Selection | null {
    if (!(selection instanceof TextSelection)) {
        return selection.map(tr.doc, tr.mapping);
    }
    const forward = selection.anchor <= selection.head;
    const anchor = tr.mapping.mapResult(selection.anchor, selection.empty || !forward ? -1 : 1);
    const head = tr.mapping.mapResult(selection.head, selection.empty || forward ? -1 : 1);
    if (anchor.deletedAcross || head.deletedAcross) {
        return null;
    }
    return TextSelection.between(tr.doc.resolve(anchor.pos), tr.doc.resolve(head.pos));
}

function changedBlocks(doc: Node, ranges: Range[]): Range[] {
    const marked = new Map<number, Range>();
    const mark = (node: Node, pos: number) => marked.set(pos, { from: pos, to: pos + node.nodeSize });
    for (const { from, to } of ranges) {
        if (from === to) {
            const $at = doc.resolve(from);
            if ($at.parent.isTextblock) {
                mark($at.parent, $at.before());
            }
            continue;
        }
        doc.nodesBetween(from, to, (node, pos) => {
            if (node.isTextblock) {
                mark(node, pos);
                return false;
            }
            return true;
        });
    }
    return [...marked.values()];
}

export function replaceText(editor: Editor, markdown: string) {
    const { state } = editor;
    const parsed = editor.markdown?.parse(markdown);
    if (!parsed) {
        return;
    }
    const next = state.schema.nodeFromJSON(parsed);
    const old = tokens(state.doc.content);
    const now = tokens(next.content);
    const found = hunks(old.keys, now.keys).map(({ a, b }) => ({
        a: [old.at[a[0]], old.at[a[1]]],
        b: [now.at[b[0]], now.at[b[1]]],
    }));
    let tr = state.tr;
    for (const { a, b } of found) {
        tr.replace(b[0], b[0] + a[1] - a[0], next.slice(b[0], b[1]));
    }
    let ranges = found.map(({ b }) => ({ from: b[0], to: b[1] }));
    if (!tr.doc.eq(next)) {
        tr = state.tr.replaceWith(0, state.doc.content.size, next.content);
        ranges = [{ from: 0, to: next.content.size }];
    }
    const kept = keptSelection(tr, state.selection);
    tr.setSelection(kept ?? TextSelection.near(tr.doc.resolve(tr.mapping.map(state.selection.head, -1)), -1));
    editor.view.updateState(EditorState.create({ doc: tr.doc, selection: tr.selection, plugins: state.plugins }));
    const turn = (changedKey.getState(state)?.turn ?? 0) + 1;
    editor.view.dispatch(
        editor.state.tr
            .setMeta(changedKey, { ranges: changedBlocks(tr.doc, ranges), turn })
            .setMeta('addToHistory', false)
            .setMeta('preventUpdate', true),
    );
    if (!kept) {
        editor.view.dom.blur();
    }
}

export const fromElsewhere = (tr: Transaction) => tr.getMeta(changedKey) !== undefined;

interface Options {
    markdown: string;
    stored: string;
    editable: boolean;
    copy: Copy;
    titles: Titles;
    onChange?: (markdown: string) => void;
    onOpen: (number: number) => void;
    onPick: (note: CitableNote) => void;
    search: (query: string, signal: AbortSignal) => Promise<CitableNote[]>;
}

export function useNoteEditor({
    markdown,
    stored,
    editable,
    copy,
    titles,
    onChange,
    onOpen,
    onPick,
    search,
}: Options): Editor | null {
    const current = useRef({ copy, onChange, stored, titles, onOpen, onPick, search });
    current.current = { copy, onChange, stored, titles, onOpen, onPick, search };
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
                    shouldShow: ({ transaction }) => !fromElsewhere(transaction),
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
                Citations.configure({
                    titles: () => current.current.titles,
                    untitled: () => current.current.copy.untitled,
                    onOpen: (number) => current.current.onOpen(number),
                }),
                CitationPicker.configure({
                    search: (query, signal) => current.current.search(query, signal),
                    allowed: (transaction) => !fromElsewhere(transaction),
                    onPick: (note) => current.current.onPick(note),
                }),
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
            redrawCitations(editor.view);
        }
    }, [editor, editable]);

    useEffect(() => {
        if (editor) {
            redrawCitations(editor.view);
        }
    }, [editor, titles]);

    return editor;
}
