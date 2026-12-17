import type { Editor } from '@tiptap/core';
import type { SuggestionProps } from '@tiptap/suggestion';
import type { Copy } from '@/i18n/en';
import type { GlyphName } from './Glyph';

export interface Block {
    id: string;
    glyph: GlyphName;
    label: keyof Copy;
    note?: keyof Copy;
    shortcut?: string;
    words: string[];
    apply: (editor: Editor) => void;
}

const blocks: Block[] = [
    {
        id: 'heading',
        glyph: 'heading',
        label: 'blockHeading',
        note: 'blockHeadingNote',
        shortcut: '##',
        words: ['heading', 'h2', 'title', 'titulo', 'encabezado'],
        apply: (editor) => editor.chain().focus().setHeading({ level: 2 }).run(),
    },
    {
        id: 'subheading',
        glyph: 'subheading',
        label: 'blockSubheading',
        shortcut: '###',
        words: ['subheading', 'h3', 'subtitulo'],
        apply: (editor) => editor.chain().focus().setHeading({ level: 3 }).run(),
    },
    {
        id: 'bullets',
        glyph: 'bullets',
        label: 'blockBullets',
        shortcut: '-',
        words: ['bulleted', 'list', 'bullet', 'lista', 'vinetas'],
        apply: (editor) => editor.chain().focus().toggleBulletList().run(),
    },
    {
        id: 'numbers',
        glyph: 'numbers',
        label: 'blockNumbers',
        shortcut: '1.',
        words: ['numbered', 'list', 'ordered', 'lista', 'numerada'],
        apply: (editor) => editor.chain().focus().toggleOrderedList().run(),
    },
    {
        id: 'checklist',
        glyph: 'checklist',
        label: 'blockChecklist',
        note: 'blockChecklistNote',
        shortcut: '[ ]',
        words: ['checklist', 'todo', 'task', 'check', 'tareas', 'casillas', 'lista'],
        apply: (editor) => editor.chain().focus().toggleTaskList().run(),
    },
    {
        id: 'table',
        glyph: 'table',
        label: 'blockTable',
        note: 'blockTableNote',
        words: ['table', 'tabla', 'grid'],
        apply: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
        id: 'text',
        glyph: 'text',
        label: 'blockText',
        words: ['text', 'paragraph', 'plain', 'texto', 'parrafo'],
        apply: (editor) => editor.chain().focus().setParagraph().run(),
    },
];

const fold = (text: string) =>
    text
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '');

export function blocksFor(query: string, copy: Copy): Block[] {
    const typed = fold(query.trim());

    return blocks.filter(
        (block) =>
            !typed ||
            fold(copy[block.label]).includes(typed) ||
            block.words.some((word) => word.startsWith(typed)) ||
            block.shortcut === typed,
    );
}

export interface SlashState {
    open: boolean;
    items: Block[];
    active: number;
    query: string;
    rect: DOMRect | null;
    byButton: boolean;
    choose: (block: Block) => void;
}

const closed: SlashState = {
    open: false,
    items: [],
    active: 0,
    query: '',
    rect: null,
    byButton: false,
    choose: () => {},
};

let state = closed;
const listeners = new Set<() => void>();

function set(next: SlashState) {
    state = next;
    for (const listener of listeners) {
        listener();
    }
}

export const slashStore = {
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
    get: () => state,
    show: (props: SuggestionProps<Block, Block>) => {
        set({
            open: true,
            items: props.items,
            active:
                props.query === state.query && state.open
                    ? Math.max(0, Math.min(state.active, props.items.length - 1))
                    : 0,
            query: props.query,
            rect: props.clientRect?.() ?? null,
            byButton: false,
            choose: (block) => props.command(block),
        });
    },
    openByButton: (editor: Editor, rect: DOMRect, copy: Copy) => {
        if (state.open) {
            set(closed);
            return;
        }
        set({
            open: true,
            items: blocksFor('', copy),
            active: 0,
            query: '',
            rect,
            byButton: true,
            choose: (block) => {
                set(closed);
                block.apply(editor);
            },
        });
    },
    keyWhenOpenedByButton: (event: KeyboardEvent): boolean => {
        if (!state.open || !state.byButton) {
            return false;
        }
        if (slashStore.key(event)) {
            return true;
        }
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
            set(closed);
        }
        return false;
    },
    hide: () => {
        if (state.open) {
            set(closed);
        }
    },
    point: (active: number) => {
        set({ ...state, active });
    },
    key: (event: KeyboardEvent): boolean => {
        if (!state.open) {
            return false;
        }
        const count = state.items.length;
        if (event.key === 'ArrowDown' && count) {
            set({ ...state, active: (state.active + 1) % count });
            return true;
        }
        if (event.key === 'ArrowUp' && count) {
            set({ ...state, active: (state.active - 1 + count) % count });
            return true;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && state.items[state.active]) {
            state.choose(state.items[state.active]);
            return true;
        }
        if (event.key === 'Escape') {
            set(closed);
            return true;
        }
        return false;
    },
};
