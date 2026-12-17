import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion, { findSuggestionMatch, type SuggestionProps } from '@tiptap/suggestion';
import type { CitableNote, NoteCitation } from '@/types';

const citation = /(?<![\p{L}\p{N}_#&/])#([1-9]\d{0,14})(?![\p{L}\p{N}_])/gu;

const outsideProse = new Set(['code', 'link']);

interface Found {
    number: number;
    from: number;
    to: number;
}

export function citationsIn(doc: Node): Found[] {
    const found: Found[] = [];
    doc.descendants((block, at) => {
        if (block.type.spec.code) {
            return false;
        }
        if (!block.isTextblock) {
            return true;
        }
        let prose = '';
        block.forEach((child) => {
            const text = child.isText ? (child.text ?? '') : '￼'.repeat(child.nodeSize);
            prose += child.marks.some((mark) => outsideProse.has(mark.type.name)) ? '￼'.repeat(text.length) : text;
        });
        for (const match of prose.matchAll(citation)) {
            const from = at + 1 + match.index;
            found.push({ number: Number(match[1]), from, to: from + match[0].length });
        }
        return false;
    });
    return found;
}

export type Titles = Map<number, string | null>;

export function titlesOf(citations: NoteCitation[]): Titles {
    return new Map(citations.map(({ number, title }) => [number, title]));
}

interface Options {
    titles: () => Titles;
    untitled: () => string;
    onOpen: (number: number) => void;
}

const citationsKey = new PluginKey<DecorationSet>('citations');

export function redrawCitations(view: { state: EditorState; dispatch: (tr: EditorState['tr']) => void }) {
    view.dispatch(view.state.tr.setMeta(citationsKey, true).setMeta('addToHistory', false));
}

function resolvedAt(state: EditorState, titles: Titles): Found | undefined {
    const { from, to } = state.selection;
    return citationsIn(state.doc).find(
        (found) => typeof titles.get(found.number) === 'string' && found.from <= from && found.to >= to,
    );
}

function decorate(doc: Node, options: Options, editable: boolean): DecorationSet {
    const titles = options.titles();
    const decorations: Decoration[] = [];
    for (const found of citationsIn(doc)) {
        const title = titles.get(found.number);
        if (typeof title !== 'string') {
            continue;
        }
        const shown = title || options.untitled();
        const cite = String(found.number);
        decorations.push(
            Decoration.inline(
                found.from,
                found.to,
                editable
                    ? { nodeName: 'span', 'data-cite': cite }
                    : { nodeName: 'a', href: `/notes/${cite}`, 'data-cite': cite, 'aria-label': `#${cite} ${shown}` },
            ),
            Decoration.widget(
                found.to,
                () => {
                    const label = document.createElement('span');
                    label.dataset.citeTitle = cite;
                    label.contentEditable = 'false';
                    label.textContent = shown;
                    if (!editable) {
                        label.setAttribute('aria-hidden', 'true');
                    }
                    return label;
                },
                { side: -1, ignoreSelection: true, key: `${cite}:${shown}:${editable}` },
            ),
        );
    }
    return DecorationSet.create(doc, decorations);
}

export const Citations = Extension.create<Options>({
    name: 'citations',
    addOptions() {
        return { titles: () => new Map(), untitled: () => '', onOpen: () => {} };
    },
    addKeyboardShortcuts() {
        return {
            'Mod-Enter': ({ editor }) => {
                const found = resolvedAt(editor.state, this.options.titles());
                if (!found) {
                    return false;
                }
                this.options.onOpen(found.number);
                return true;
            },
        };
    },
    addProseMirrorPlugins() {
        const options = this.options;
        const editor = this.editor;
        return [
            new Plugin<DecorationSet>({
                key: citationsKey,
                state: {
                    init: (_, state) => decorate(state.doc, options, editor.isEditable),
                    apply: (tr, set) =>
                        tr.docChanged || tr.getMeta(citationsKey) ? decorate(tr.doc, options, editor.isEditable) : set,
                },
                props: {
                    decorations: (state) => citationsKey.getState(state),
                    handleDOMEvents: {
                        click: (_view, event) => {
                            const target = (event.target as HTMLElement).closest<HTMLElement>(
                                '[data-cite], [data-cite-title]',
                            );
                            if (!target || event.button !== 0) {
                                return false;
                            }
                            const number = Number(target.dataset.cite ?? target.dataset.citeTitle);
                            if (!editor.isEditable && (event.metaKey || event.ctrlKey || event.shiftKey)) {
                                return false;
                            }
                            event.preventDefault();
                            options.onOpen(number);
                            return true;
                        },
                    },
                },
            }),
        ];
    },
});

export interface PickerState {
    open: boolean;
    loading: boolean;
    items: CitableNote[];
    active: number;
    query: string;
    rect: DOMRect | null;
    rectOf: () => DOMRect | null;
    choose: (note: CitableNote) => void;
}

const closed: PickerState = {
    open: false,
    loading: false,
    items: [],
    active: 0,
    query: '',
    rect: null,
    rectOf: () => null,
    choose: () => {},
};

export function bySpace(notes: CitableNote[]): CitableNote[] {
    const spaces = [...new Set(notes.map((note) => note.space))];
    return spaces.flatMap((space) => notes.filter((note) => note.space === space));
}

let picker = closed;
const listeners = new Set<() => void>();

function set(next: PickerState) {
    picker = next;
    for (const listener of listeners) {
        listener();
    }
}

export const pickerStore = {
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
    get: () => picker,
    show: (props: SuggestionProps<CitableNote, CitableNote>) => {
        const items = props.loading && picker.open ? picker.items : props.items;
        set({
            open: true,
            loading: props.loading,
            items,
            active:
                props.query === picker.query && picker.open
                    ? Math.min(picker.active, Math.max(0, items.length - 1))
                    : 0,
            query: props.query,
            rect: props.clientRect?.() ?? null,
            rectOf: () => props.clientRect?.() ?? null,
            choose: (note) => props.command(note),
        });
    },
    follow: () => {
        if (picker.open) {
            set({ ...picker, rect: picker.rectOf() });
        }
    },
    hide: () => {
        if (picker.open) {
            set(closed);
        }
    },
    renew: async (search: (query: string) => Promise<CitableNote[]>) => {
        if (!picker.open) {
            return;
        }
        const { query } = picker;
        const items = await search(query).catch(() => []);
        if (picker.open && !picker.loading && picker.query === query) {
            set({ ...picker, items, active: Math.min(picker.active, Math.max(0, items.length - 1)) });
        }
    },
    point: (active: number) => set({ ...picker, active }),
    key: (event: KeyboardEvent): boolean => {
        const count = picker.items.length;
        if (!picker.open || !count) {
            return false;
        }
        const handled = ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key);
        if (picker.loading) {
            return handled;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const step = event.key === 'ArrowDown' ? 1 : count - 1;
            set({ ...picker, active: (picker.active + step) % count });
            return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
            picker.choose(picker.items[picker.active]);
            return true;
        }
        return false;
    },
};

interface PickerOptions {
    search: (query: string, signal: AbortSignal) => Promise<CitableNote[]>;
    allowed: (transaction: EditorState['tr']) => boolean;
    onPick: (note: CitableNote) => void;
}

const pickerKey = new PluginKey('citation-picker');

export const CitationPicker = Extension.create<PickerOptions>({
    name: 'citationPicker',
    addOptions() {
        return { search: async () => [], allowed: () => true, onPick: () => {} };
    },
    addProseMirrorPlugins() {
        const options = this.options;
        let showing = false;
        return [
            Suggestion<CitableNote, CitableNote>({
                pluginKey: pickerKey,
                editor: this.editor,
                char: '#',
                allowedPrefixes: [' ', '(', '['],
                debounce: 120,
                findSuggestionMatch: (config) => {
                    const match = findSuggestionMatch({ ...config, allowSpaces: true });
                    if (!match) {
                        return null;
                    }
                    const { query } = match;
                    if (/^\s/.test(query) || /\s\s/.test(query)) {
                        return null;
                    }
                    if (/^\d/.test(query)) {
                        return /^\d+$/.test(query) ? match : null;
                    }
                    if (/\s/.test(query) && picker.items.length === 0 && !picker.loading) {
                        return null;
                    }
                    return match;
                },
                allow: ({ state, range, isActive }) => {
                    showing = isActive === true;
                    const hash = state.doc.nodeAt(range.from);
                    return (
                        !state.doc.resolve(range.from).parent.type.spec.code &&
                        !hash?.marks.some((mark) => outsideProse.has(mark.type.name))
                    );
                },
                shouldShow: ({ transaction }) => (showing || transaction.docChanged) && options.allowed(transaction),
                items: ({ query, signal }) => options.search(query, signal),
                command: ({ editor, range, props }) => {
                    options.onPick(props);
                    const spaced = editor.state.doc.textBetween(range.to, range.to + 1, '', '') === ' ';
                    editor
                        .chain()
                        .focus()
                        .insertContentAt(
                            { from: range.from, to: spaced ? range.to + 1 : range.to },
                            `#${props.number} `,
                        )
                        .run();
                },
                render: () => ({
                    onStart: (props) => pickerStore.show(props),
                    onUpdate: (props) => pickerStore.show(props),
                    onKeyDown: ({ event }) => pickerStore.key(event),
                    onExit: () => pickerStore.hide(),
                }),
            }),
        ];
    },
    onBlur() {
        pickerStore.hide();
    },
});
