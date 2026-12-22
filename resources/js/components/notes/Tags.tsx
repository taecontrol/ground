import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { floating, option } from './EditorMenus';

export const MOST_TAGS = 30;
export const TAG_LENGTH = 60;
const OFFERED = 6;

const chip = 'inline-flex min-h-7 max-w-full items-center rounded-small bg-tint text-[14px] font-medium text-sub';

interface Props {
    tags: string[];
    choices: string[];
    onChange?: (tags: string[]) => void;
    children?: ReactNode;
}

export function Tags({ tags, choices, onChange, children }: Props) {
    const { copy } = useLocale();
    const [adding, setAdding] = useState(false);
    const [text, setText] = useState('');
    const [active, setActive] = useState(0);
    const field = useRef<HTMLInputElement>(null);
    const addButton = useRef<HTMLButtonElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const list = useId();
    const typed = text.trim().replace(/\s+/g, ' ');
    const lower = typed.toLowerCase();
    const has = (tag: string) => tags.some((mine) => mine.toLowerCase() === tag.toLowerCase());
    const offered = [...new Set(choices)]
        .filter((tag) => !has(tag) && tag.toLowerCase().includes(lower))
        .sort((a, b) => Number(b.toLowerCase() === lower) - Number(a.toLowerCase() === lower))
        .slice(0, OFFERED);
    const known = has(typed) || offered.some((tag) => tag.toLowerCase() === lower);
    const options = typed && !known ? [...offered, typed] : offered;

    useLayoutEffect(() => {
        if (adding) {
            field.current?.focus();
        }
    }, [adding]);

    useEffect(() => {
        document.getElementById(`${list}-${active}`)?.scrollIntoView({ block: 'nearest' });
    }, [list, active, text]);

    if (!onChange && tags.length === 0) {
        return null;
    }

    function add(tag: string) {
        if (onChange && !has(tag)) {
            onChange([...tags, tag]);
        }
        setText('');
        setActive(0);
        if (tags.length + 1 >= MOST_TAGS) {
            close(true);
        }
    }

    function close(refocus: boolean) {
        setText('');
        setActive(0);
        setAdding(false);
        if (refocus) {
            window.requestAnimationFrame(() => addButton.current?.focus());
        }
    }

    function remove(tag: string, place: number) {
        onChange?.(tags.filter((other) => other !== tag));
        window.requestAnimationFrame(() => {
            const rest = box.current?.querySelectorAll<HTMLElement>('[data-remove]');
            (rest?.[Math.min(place, (rest?.length ?? 1) - 1)] ?? addButton.current)?.focus();
        });
    }

    return (
        <div ref={box} className="relative mt-3 flex flex-wrap items-center gap-1.5">
            {tags.map((tag, place) =>
                onChange ? (
                    <span key={tag} className={cn(chip, 'pl-2.5')}>
                        <span className="wrap-anywhere">{tag}</span>
                        <button
                            type="button"
                            data-remove=""
                            aria-label={fill(copy.removeTag, { tag })}
                            className="ml-0.5 grid size-7 flex-none place-items-center rounded-small hover:bg-hover hover:text-ink max-md:size-9"
                            onClick={() => remove(tag, place)}
                        >
                            <Icon name="close" className="size-3.5" />
                        </button>
                    </span>
                ) : (
                    <span key={tag} className={cn(chip, 'px-2.5 py-1 wrap-anywhere')}>
                        {tag}
                    </span>
                ),
            )}
            {onChange && !adding && tags.length < MOST_TAGS && (
                <Button
                    ref={addButton}
                    variant="ghost"
                    className="gap-1 px-2 hover:text-blue"
                    onClick={() => setAdding(true)}
                >
                    <Icon name="add" className="size-4" />
                    {copy.addTag}
                </Button>
            )}
            {onChange && adding && tags.length < MOST_TAGS && (
                <>
                    <input
                        ref={field}
                        role="combobox"
                        aria-label={copy.addTag}
                        aria-expanded={options.length > 0}
                        aria-controls={list}
                        aria-autocomplete="list"
                        aria-activedescendant={options[active] ? `${list}-${active}` : undefined}
                        placeholder={copy.tagName}
                        value={text}
                        className="h-8 w-[170px] rounded-small border border-edge bg-surface px-2.5 text-[14px] placeholder:text-sub max-md:h-9 max-md:focus:border-transparent max-md:focus:outline-blue md:focus:border-blue md:focus:outline-3 md:focus:outline-offset-2 md:focus:outline-focus"
                        onChange={(event) => {
                            setText(
                                Array.from(event.target.value.replace(/\p{Cc}+/gu, ' '))
                                    .slice(0, TAG_LENGTH)
                                    .join(''),
                            );
                            setActive(0);
                        }}
                        onBlur={() => close(false)}
                        onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing) {
                                return;
                            }
                            if (event.key === 'ArrowDown' && options.length) {
                                event.preventDefault();
                                setActive((active + 1) % options.length);
                            } else if (event.key === 'ArrowUp' && options.length) {
                                event.preventDefault();
                                setActive((active - 1 + options.length) % options.length);
                            } else if (event.key === 'Enter') {
                                event.preventDefault();
                                if (options[active]) {
                                    add(options[active]);
                                }
                            } else if (event.key === 'Escape') {
                                event.preventDefault();
                                event.stopPropagation();
                                close(true);
                            }
                        }}
                    />
                    {options.length > 0 && (
                        <ul
                            id={list}
                            role="listbox"
                            aria-label={copy.addTag}
                            className={cn(floating, 'absolute top-full left-0 z-20 mt-1 w-[320px] max-w-full p-1.5')}
                            onPointerDown={(event) => event.preventDefault()}
                        >
                            {options.map((tag, place) => (
                                <li
                                    key={tag}
                                    id={`${list}-${place}`}
                                    role="option"
                                    aria-selected={place === active}
                                    className={cn(
                                        option,
                                        'flex items-center gap-2 px-2.5 py-1.5 text-[14px] wrap-anywhere',
                                    )}
                                    onPointerMove={() => setActive(place)}
                                    onClick={() => add(tag)}
                                >
                                    {place === offered.length ? (
                                        <>
                                            <Icon name="add" className="size-4 flex-none text-sub" />
                                            {fill(copy.createTag, { tag })}
                                        </>
                                    ) : (
                                        tag
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
            {children}
        </div>
    );
}
