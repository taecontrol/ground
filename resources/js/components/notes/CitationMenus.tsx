import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/ui/Icon';
import { Menu, MenuEntry } from '@/components/ui/Menu';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { CitableNote } from '@/types';
import { pickerStore } from './citations';
import type { Editor } from './editor';
import { floating, option } from './EditorMenus';

interface Group {
    space: string;
    name: string;
    notes: { note: CitableNote; place: number }[];
}

function grouped(notes: CitableNote[]): Group[] {
    const groups: Group[] = [];
    notes.forEach((note, place) => {
        const group = groups.find((found) => found.space === note.space);
        if (group) {
            group.notes.push({ note, place });
        } else {
            groups.push({ space: note.space, name: note.space_name, notes: [{ note, place }] });
        }
    });
    return groups;
}

export function CitationPickerMenu({ editor }: { editor: Editor }) {
    const picker = useSyncExternalStore(pickerStore.subscribe, pickerStore.get);
    const id = useId();
    const { copy } = useLocale();
    const box = useRef<HTMLDivElement>(null);
    const [placed, setPlaced] = useState(false);
    const groups = grouped(picker.items);
    const active = picker.items[picker.active];

    const place = useCallback(() => {
        const at = pickerStore.get().rect;
        const menu = box.current;
        if (!at || !menu) {
            setPlaced(false);
            return;
        }
        const below = at.bottom + 6;
        const top =
            below + menu.offsetHeight > window.innerHeight - 8 ? Math.max(8, at.top - menu.offsetHeight - 6) : below;
        const left = Math.min(Math.max(8, at.left - 6), window.innerWidth - menu.offsetWidth - 8);
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
        setPlaced(true);
    }, []);

    useLayoutEffect(place, [picker, place]);

    useEffect(() => {
        if (!picker.open) {
            return;
        }
        const follow = () => pickerStore.follow();
        window.addEventListener('scroll', follow, true);
        window.addEventListener('resize', follow);
        return () => {
            window.removeEventListener('scroll', follow, true);
            window.removeEventListener('resize', follow);
        };
    }, [picker.open, place]);

    useEffect(() => {
        const dom = editor.view.dom;
        if (picker.open) {
            dom.setAttribute('aria-expanded', 'true');
            dom.setAttribute('aria-controls', id);
            dom.setAttribute('aria-haspopup', 'listbox');
            if (active) dom.setAttribute('aria-activedescendant', `${id}-${active.number}`);
            else dom.removeAttribute('aria-activedescendant');
        } else {
            dom.removeAttribute('aria-expanded');
            dom.removeAttribute('aria-controls');
            dom.removeAttribute('aria-activedescendant');
        }
    }, [picker.open, active, editor, id]);

    useEffect(() => {
        box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    }, [picker.active]);

    if (!picker.open) {
        return null;
    }

    const status = picker.items.length > 0 ? '' : picker.loading ? copy.searchingNotes : copy.noNoteMatches;

    return createPortal(
        <div
            ref={box}
            className={cn(
                floating,
                'fixed z-50 w-[340px] max-w-[calc(100vw-16px)] p-1.5 motion-safe:animate-[open_120ms_both]',
                !placed && 'invisible',
            )}
            onPointerDown={(event) => event.preventDefault()}
        >
            <div
                id={id}
                role="listbox"
                aria-label={copy.citeNote}
                aria-busy={picker.loading}
                className={cn('max-h-[min(380px,52dvh)] overflow-y-auto', picker.loading && 'pointer-events-none')}
            >
                {groups.map((group) => (
                    <ul key={group.space} role="group" aria-labelledby={`${id}-${group.space}`} className="pb-1">
                        <li
                            role="presentation"
                            id={`${id}-${group.space}`}
                            className="truncate px-2.5 pt-2 pb-1 text-[13px] font-semibold text-sub"
                        >
                            {group.name}
                        </li>
                        {group.notes.map(({ note, place: at }) => (
                            <li
                                key={note.number}
                                id={`${id}-${note.number}`}
                                role="option"
                                aria-selected={at === picker.active}
                                className={cn(option, 'flex min-h-10 items-center gap-3 px-2.5 py-1.5 max-md:min-h-11')}
                                onPointerMove={() => pickerStore.point(at)}
                                onClick={() => picker.choose(note)}
                            >
                                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                                    {note.title || copy.untitled}
                                </span>
                                <code className="flex-none text-[13px] text-sub tabular-nums">#{note.number}</code>
                            </li>
                        ))}
                    </ul>
                ))}
            </div>
            <p role="status" className={cn('px-2.5 text-[14px] text-sub', status && 'py-2')}>
                {status}
            </p>
        </div>,
        document.body,
    );
}

export function CitedIn({
    citers,
    here,
    onOpen,
}: {
    citers: CitableNote[];
    here: string;
    onOpen: (number: number) => void;
}) {
    const { copy } = useLocale();
    if (citers.length === 0) {
        return null;
    }

    return (
        <Menu
            id="cited-in"
            label={`${copy.citedIn} ${citers.length}`}
            wide
            trigger={
                <>
                    <Icon name="link" className="size-[18px]" />
                    <span className="@max-[580px]:sr-only">{copy.citedIn}</span>
                    <span className="tabular-nums">{citers.length}</span>
                </>
            }
        >
            {(choose) =>
                citers.map((citer) => (
                    <MenuEntry key={citer.number} onClick={choose(() => onOpen(citer.number))}>
                        <span className="text-[15px] font-medium wrap-anywhere text-ink">
                            {citer.title || copy.untitled}
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-normal text-sub">
                            <code className="tabular-nums">#{citer.number}</code>
                            {citer.space !== here && (
                                <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate">{citer.space_name}</span>
                                </>
                            )}
                        </span>
                    </MenuEntry>
                ))
            }
        </Menu>
    );
}
