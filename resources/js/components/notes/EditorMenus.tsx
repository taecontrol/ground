import { useEditorState } from '@tiptap/react';
import { BubbleMenu, FloatingMenu } from '@tiptap/react/menus';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { actionSize, pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { useLocale } from '@/i18n/locale';
import { usePhoneWidth } from '@/lib/viewport';
import { deleteRow, markDoomed, type Doomed, type Editor } from './editor';
import { Glyph } from './Glyph';
import { slashStore } from './slash';

export const floating = 'rounded-[19px] border border-edge bg-raised shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]';

export const option = 'cursor-pointer rounded-button aria-selected:bg-hover';

export function SlashMenu({ editor }: { editor: Editor }) {
    const slash = useSyncExternalStore(slashStore.subscribe, slashStore.get);
    const id = useId();
    const { copy } = useLocale();
    const box = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
    const label = copy.blocks;

    useLayoutEffect(() => {
        if (!slash.open || !slash.rect) {
            setPlace(null);
            return;
        }
        const at = slash.rect;
        const height = box.current?.offsetHeight ?? 320;
        const width = box.current?.offsetWidth ?? 300;
        const below = at.bottom + 6;
        const top = below + height > window.innerHeight - 8 ? Math.max(8, at.top - height - 6) : below;
        const left = Math.min(Math.max(8, at.left - 6), window.innerWidth - width - 8);
        setPlace({ left, top });
        if (box.current) {
            box.current.style.left = `${left}px`;
            box.current.style.top = `${top}px`;
        }
    }, [slash]);

    useEffect(() => {
        const dom = editor.view.dom;
        const chosen = slash.items[slash.active];
        if (slash.open) {
            dom.setAttribute('aria-expanded', 'true');
            dom.setAttribute('aria-controls', id);
            dom.setAttribute('aria-haspopup', 'listbox');
            if (chosen) dom.setAttribute('aria-activedescendant', `${id}-${chosen.id}`);
            else dom.removeAttribute('aria-activedescendant');
        } else {
            dom.removeAttribute('aria-expanded');
            dom.removeAttribute('aria-controls');
            dom.removeAttribute('aria-activedescendant');
        }
    }, [slash, editor, id]);

    useEffect(() => {
        box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    }, [slash.active]);

    if (!slash.open) return null;

    return createPortal(
        <div
            ref={box}
            className={cn(
                floating,
                'fixed z-50 w-[300px] max-w-[calc(100vw-16px)] p-1.5 motion-safe:animate-[open_120ms_both]',
                !place && 'invisible',
            )}
            onPointerDown={(event) => event.preventDefault()}
        >
            <ul id={id} role="listbox" aria-label={label} className="max-h-[min(340px,50dvh)] overflow-y-auto">
                {slash.items.map((block, place) => (
                    <li
                        key={block.id}
                        id={`${id}-${block.id}`}
                        role="option"
                        aria-selected={place === slash.active}
                        className={cn(option, 'flex items-center gap-3 px-2 py-1.5')}
                        onPointerMove={() => slashStore.point(place)}
                        onClick={() => slash.choose(block)}
                    >
                        <span className="grid size-9 flex-none place-items-center rounded-small border border-rule bg-raised text-ink">
                            <Glyph name={block.glyph} className="size-[18px]" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col leading-[1.25]">
                            <span className="text-[15px] font-medium">{copy[block.label]}</span>
                            {block.note && <span className="text-[13px] text-sub">{copy[block.note]}</span>}
                        </span>
                        {block.shortcut && (
                            <code className="flex-none text-[12.5px] text-sub" aria-hidden="true">
                                {block.shortcut}
                            </code>
                        )}
                    </li>
                ))}
                {slash.items.length === 0 && (
                    <li className="px-2.5 py-2 text-[14px] text-sub">{copy.nothingMatches}</li>
                )}
            </ul>
        </div>,
        document.body,
    );
}

function onEmptyLine(editor: Editor): boolean {
    const { $from, empty } = editor.state.selection;
    return (
        editor.isEditable &&
        editor.isFocused &&
        empty &&
        $from.parent.type.name === 'paragraph' &&
        $from.parent.content.size === 0 &&
        !editor.isActive('table')
    );
}

const plusOptions = { placement: 'left' as const, offset: 10 };
const showPlus = ({ editor }: { editor: unknown }) => onEmptyLine(editor as Editor) && !slashStore.get().open;
const showTable = ({ editor }: { editor: { isEditable: boolean; isActive: (name: string) => boolean } }) =>
    editor.isEditable && editor.isActive('table');

export function PlusButton({ editor }: { editor: Editor }) {
    const { copy } = useLocale();
    const label = copy.addBlock;
    return (
        <FloatingMenu editor={editor} shouldShow={showPlus} options={plusOptions} className="z-10 @max-[580px]:hidden">
            <button
                type="button"
                tabIndex={-1}
                aria-label={label}
                title={label}
                className={cn(pressable, 'size-8 rounded-small text-sub hover:bg-tint hover:text-blue')}
                onPointerDown={(event) => event.preventDefault()}
                onClick={(event) => slashStore.openByButton(editor, event.currentTarget.getBoundingClientRect(), copy)}
            >
                <Icon name="add" className="size-[18px]" />
            </button>
        </FloatingMenu>
    );
}

function useKeyboardInset() {
    const [inset, setInset] = useState(0);
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const measure = () => setInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
        measure();
        viewport.addEventListener('resize', measure);
        viewport.addEventListener('scroll', measure);
        return () => {
            viewport.removeEventListener('resize', measure);
            viewport.removeEventListener('scroll', measure);
        };
    }, []);
    return inset;
}

export function FormatButton({ editor }: { editor: Editor }) {
    const { copy } = useLocale();
    const phone = usePhoneWidth();
    const inset = useKeyboardInset();
    const bar = useRef<HTMLDivElement>(null);
    const active = useEditorState({
        editor,
        selector: ({ editor }) => editor.isEditable && editor.isFocused && !editor.isActive('table'),
    });
    const shown = phone && active;
    useLayoutEffect(() => {
        if (bar.current) {
            bar.current.style.bottom = `${inset}px`;
        }
    }, [inset, shown]);
    const slash = useSyncExternalStore(slashStore.subscribe, slashStore.get);
    if (!shown) {
        return null;
    }
    return createPortal(
        <div
            ref={bar}
            data-over-keyboard={inset > 0 ? '' : undefined}
            className="fixed inset-x-0 bottom-0 z-40 flex justify-end border-t border-rule bg-raised pt-1.5 pr-[max(12px,env(safe-area-inset-right))] pb-[calc(6px+env(safe-area-inset-bottom))] pl-3 data-over-keyboard:pb-1.5"
        >
            <button
                type="button"
                aria-expanded={slash.open && slash.byButton}
                aria-haspopup="listbox"
                className={cn(
                    pressable,
                    actionSize,
                    'gap-2 rounded-small px-3.5 text-[14px] font-medium text-ink hover:bg-tint aria-expanded:bg-sky aria-expanded:text-blue',
                )}
                onPointerDown={(event) => event.preventDefault()}
                onClick={(event) => slashStore.openByButton(editor, event.currentTarget.getBoundingClientRect(), copy)}
            >
                <Glyph name="heading" className="size-[18px]" />
                {copy.format}
            </button>
        </div>,
        document.body,
    );
}

function tableOf(editor: Editor): HTMLElement | null {
    const at = editor.view.domAtPos(editor.state.selection.from).node;
    const element = at instanceof HTMLElement ? at : at.parentElement;
    return element?.closest('table') ?? null;
}

export function TableBar({ editor }: { editor: Editor }) {
    const { copy } = useLocale();
    const [more, setMore] = useState(false);
    const bar = useRef<HTMLDivElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const returnTo = useRef<HTMLElement | null>(null);
    const [scroller, setScroller] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => setScroller(editor.view.dom.closest<HTMLElement>('[data-note-scroll]')), [editor]);
    const options = useMemo(
        () => ({ placement: 'bottom-end' as const, offset: 6, scrollTarget: scroller ?? window }),
        [scroller],
    );
    const anchor = useCallback(() => {
        const table = tableOf(editor);
        return table ? { getBoundingClientRect: () => table.getBoundingClientRect() } : null;
    }, [editor]);

    useEffect(() => {
        const dom = editor.view.dom;
        const enter = (event: KeyboardEvent) => {
            if (event.key !== 'F10' || !event.altKey || !editor.isActive('table')) return;
            event.preventDefault();
            bar.current?.querySelector<HTMLButtonElement>('button')?.focus();
        };
        const leave = () => {
            if (!editor.isActive('table')) setMore(false);
        };
        dom.addEventListener('keydown', enter);
        editor.on('selectionUpdate', leave);
        return () => {
            dom.removeEventListener('keydown', enter);
            editor.off('selectionUpdate', leave);
        };
    }, [editor]);

    useEffect(() => {
        if (more) menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }, [more]);

    function closeMore() {
        setMore(false);
        if (returnTo.current && bar.current?.contains(returnTo.current)) returnTo.current.focus();
        else editor.commands.focus();
    }

    const tool = cn(
        pressable,
        actionSize,
        'gap-1.5 rounded-small px-2.5 text-[13.5px] font-medium text-ink hover:bg-tint',
    );
    const item = cn(
        pressable,
        'w-full justify-start gap-2.5 px-2.5 py-2 text-left text-[14px] font-medium hover:bg-hover',
    );

    return (
        <BubbleMenu
            key={scroller ? 'note' : 'window'}
            editor={editor}
            pluginKey="tableBar"
            shouldShow={showTable}
            getReferencedVirtualElement={anchor}
            options={options}
            className="z-10"
        >
            <div
                ref={bar}
                role="toolbar"
                aria-label={copy.blockTable}
                aria-keyshortcuts="Alt+F10"
                className="relative flex items-center gap-0.5 rounded-button border border-edge bg-raised p-[3px] shadow-[0_4px_14px_#152a5018]"
                onPointerDown={(event) => event.preventDefault()}
                onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        if (more) closeMore();
                        else editor.commands.focus();
                        return;
                    }
                    if (more || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                    const tools = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button')];
                    const at = tools.indexOf(document.activeElement as HTMLButtonElement);
                    const step = event.key === 'ArrowRight' ? 1 : -1;
                    tools[(at + step + tools.length) % tools.length]?.focus();
                }}
            >
                <button
                    type="button"
                    className={tool}
                    aria-label={copy.addRow}
                    onClick={() => editor.chain().focus().addRowAfter().run()}
                >
                    <Glyph name="row" className="size-4 text-sub" />
                    {copy.tableRow}
                </button>
                <button
                    type="button"
                    tabIndex={-1}
                    className={tool}
                    aria-label={copy.addColumn}
                    onClick={() => editor.chain().focus().addColumnAfter().run()}
                >
                    <Glyph name="column" className="size-4 text-sub" />
                    {copy.tableColumn}
                </button>
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={copy.moreTable}
                    aria-expanded={more}
                    aria-haspopup="menu"
                    className={cn(tool, 'px-1.5 aria-expanded:bg-sky aria-expanded:text-blue')}
                    onClick={() => {
                        if (more) {
                            closeMore();
                            return;
                        }
                        returnTo.current = document.activeElement as HTMLElement | null;
                        setMore(true);
                    }}
                >
                    <Icon name="more" className="size-5" />
                </button>
                {more && (
                    <div
                        ref={menu}
                        role="menu"
                        className={cn(floating, 'absolute top-full right-0 mt-1 w-[210px] p-1.5')}
                        onKeyDown={(event) => {
                            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                            event.preventDefault();
                            const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
                            const at = items.indexOf(document.activeElement as HTMLButtonElement);
                            const step = event.key === 'ArrowDown' ? 1 : -1;
                            items[(at + step + items.length) % items.length]?.focus();
                        }}
                    >
                        {(
                            [
                                { label: copy.deleteRow, doomed: 'row', run: () => deleteRow(editor) },
                                {
                                    label: copy.deleteColumn,
                                    doomed: 'column',
                                    run: () => editor.chain().focus().deleteColumn().run(),
                                },
                                {
                                    label: copy.deleteTable,
                                    doomed: 'table',
                                    run: () => editor.chain().focus().deleteTable().run(),
                                },
                            ] as { label: string; doomed: Doomed; run: () => void }[]
                        ).map((choice) => (
                            <button
                                key={choice.label}
                                type="button"
                                role="menuitem"
                                tabIndex={-1}
                                className={item}
                                onPointerEnter={() => markDoomed(editor, choice.doomed)}
                                onPointerLeave={() => markDoomed(editor, null)}
                                onFocus={() => markDoomed(editor, choice.doomed)}
                                onBlur={() => markDoomed(editor, null)}
                                onClick={() => {
                                    setMore(false);
                                    markDoomed(editor, null);
                                    choice.run();
                                }}
                            >
                                {choice.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </BubbleMenu>
    );
}
