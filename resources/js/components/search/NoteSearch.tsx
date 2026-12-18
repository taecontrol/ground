import { Link } from '@inertiajs/react';
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { SearchFilters } from './SearchFilters';
import { fold, useSearch, type Hit, type Preview, type Query, type Results } from './search';

const NoteBody = lazy(() => import('./NoteBody'));

export function NoteSearch() {
    const { copy } = useLocale();
    const [open, setOpen] = useState(false);
    const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

    useEffect(() => {
        function shortcut(event: globalThis.KeyboardEvent) {
            if (
                event.defaultPrevented ||
                event.isComposing ||
                event.altKey ||
                event.shiftKey ||
                event.key.toLowerCase() !== 'k' ||
                !(mac ? event.metaKey : event.ctrlKey)
            )
                return;
            if (!open && document.querySelector('dialog[open]')) return;
            event.preventDefault();
            if (!event.repeat) setOpen(!open);
        }
        const close = () => setOpen(false);
        document.addEventListener('keydown', shortcut);
        window.addEventListener('pagehide', close);
        window.addEventListener('popstate', close);
        return () => {
            document.removeEventListener('keydown', shortcut);
            window.removeEventListener('pagehide', close);
            window.removeEventListener('popstate', close);
        };
    }, [mac, open]);

    return (
        <>
            <Button
                variant="outline"
                aria-label={copy.searchNotes}
                aria-haspopup="dialog"
                aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}
                onClick={() => setOpen(true)}
                className="-mt-1 -mb-1 min-h-10 justify-start border-edge px-2.5 py-0 hover:border-blue hover:bg-white max-md:m-0 max-md:size-11 max-md:shrink-0 max-md:justify-center max-md:border-0 max-md:bg-transparent max-md:p-0"
            >
                <Icon name="find" className="text-sub max-md:size-[21px] max-md:text-ink" />
                <span className="max-md:hidden">{copy.searchNotes}</span>
                <kbd className="ml-auto font-mono text-[12px] font-medium text-sub max-md:hidden">
                    {mac ? '⌘ K' : 'Ctrl K'}
                </kbd>
            </Button>
            {open && <SearchDialog close={() => setOpen(false)} />}
        </>
    );
}

interface Selection {
    number?: number;
    offset?: number;
    open?: boolean;
}

function SearchDialog({ close }: { close: () => void }) {
    const { copy } = useLocale();
    const [query, setQuery] = useState<Query>({ q: '' });
    const [expanded, setExpanded] = useState(false);
    const [selected, select] = useState<Selection>();
    const { data, choices, preview, retry, reading, open, back } = useSearch(query);
    const number = reading ?? preview?.number;
    return (
        <Dialog
            align="start"
            width="search"
            title={copy.searchNotes}
            onBack={reading === undefined ? undefined : back}
            onClose={close}
        >
            {number !== undefined ? (
                <Reader
                    number={number}
                    data={preview?.note}
                    retry={preview?.missing || reading === undefined ? undefined : retry}
                    close={close}
                    back={back}
                    returning={reading === undefined}
                />
            ) : (
                <SearchList
                    data={data}
                    choices={choices}
                    retry={retry}
                    query={query}
                    change={(next) => {
                        select(undefined);
                        setQuery(next);
                    }}
                    expanded={expanded}
                    toggle={() => setExpanded(!expanded)}
                    selected={selected}
                    select={select}
                    open={(number) => {
                        select({ number });
                        open(number);
                    }}
                    close={close}
                />
            )}
        </Dialog>
    );
}

const header =
    'flex h-[68px] shrink-0 items-center gap-2 border-b border-rule pr-3 pl-[22px] max-md:h-16 max-md:gap-1 max-md:pr-2 max-md:pl-[18px]';
const status = 'px-[22px] pt-7 pb-8 text-center';

interface ListProps {
    data?: Results | null;
    choices?: Results | null;
    retry: () => void;
    query: Query;
    change: (query: Query) => void;
    expanded: boolean;
    toggle: () => void;
    selected?: Selection;
    select: (selection?: Selection) => void;
    open: (number: number) => void;
    close: () => void;
}

function SearchList({
    data,
    choices,
    retry,
    query,
    change,
    expanded,
    toggle,
    selected,
    select,
    open,
    close,
}: ListProps) {
    const { copy } = useLocale();
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const hits = data?.hits ?? [];
    const start = Math.max(
        0,
        hits.findIndex((row) => row.number === selected?.number),
    );
    const index = hits.length ? (((start + (selected?.offset ?? 0)) % hits.length) + hits.length) % hits.length : 0;
    const active = hits[index]?.number;
    const blank = !Object.values(query).some((value) => value?.trim());
    const invalid = Boolean(query.from && query.to && query.from > query.to);
    const terms = useMemo(
        () => fold(query.q.replace(/(?:^|\s)#\d+(?=\s|$)/gu, ' ')).match(/[\p{L}\p{N}]+/gu) ?? [],
        [query.q],
    );

    useLayoutEffect(() => {
        input.current?.focus({ preventScroll: true });
    }, []);
    useLayoutEffect(() => {
        if (data === undefined || !selected) return;
        if (selected.open && active !== undefined) {
            open(active);
        } else if (selected.open || selected.offset !== undefined || selected.number !== active) {
            select(active === undefined ? undefined : { number: active });
        }
    }, [active, data, open, select, selected]);
    useLayoutEffect(() => {
        if (active !== undefined && selected !== undefined)
            list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    }, [active, selected]);

    function keydown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            if (active !== undefined) open(active);
            else if (data === null) retry();
            else if (!data && !blank) select({ ...selected, open: true });
        }
        if (!blank && data !== null && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            if (hits.length) select({ number: hits[(index + step + hits.length) % hits.length].number });
            else if (!data) select({ ...selected, offset: (selected?.offset ?? 0) + step });
        }
    }

    return (
        <>
            <div
                className={cn(
                    header,
                    'has-[input:focus]:border-transparent has-[input:focus]:shadow-[inset_0_-2px_var(--color-blue)]',
                )}
            >
                <Icon name="find" className="mr-1 size-[23px] text-blue max-md:size-[21px]" />
                <input
                    ref={input}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={hits.length > 0}
                    aria-controls="search-results"
                    aria-activedescendant={active !== undefined ? 'result-' + active : undefined}
                    aria-label={copy.searchNotes}
                    placeholder={copy.searchNotes}
                    maxLength={200}
                    autoComplete="off"
                    spellCheck={false}
                    value={query.q}
                    className="min-h-11 min-w-0 flex-1 text-[21px] leading-tight font-medium caret-blue outline-none placeholder:text-sub max-md:text-[19px]"
                    onChange={(event) => change({ ...query, q: event.target.value })}
                    onKeyDown={keydown}
                />
                {query.q && (
                    <Button
                        variant="link"
                        className="px-2"
                        onClick={() => {
                            change({ ...query, q: '' });
                            input.current?.focus();
                        }}
                    >
                        {copy.searchClear}
                    </Button>
                )}
                <IconButton icon="close" className="size-11" label={copy.close} onClick={close} />
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
                <SearchFilters
                    query={query}
                    choices={choices}
                    expanded={expanded}
                    toggle={toggle}
                    change={change}
                    clear={() => {
                        change({ q: query.q });
                        input.current?.focus();
                    }}
                />
                {data === null ? (
                    <Failure retry={retry} message={copy.searchFailed} />
                ) : invalid ? (
                    !expanded && (
                        <p role="alert" className={cn(status, 'text-red')}>
                            {copy.searchRange}
                        </p>
                    )
                ) : (
                    <p role="status" className={hits.length ? 'sr-only' : status}>
                        {blank
                            ? copy.searchHint
                            : !data
                              ? copy.searchingNotes
                              : hits.length
                                ? fill(copy.searchCount, { n: String(hits.length) })
                                : copy.noNoteMatches}
                    </p>
                )}
                <div
                    ref={list}
                    id="search-results"
                    role="listbox"
                    aria-label={copy.notes}
                    className="p-2 pt-0 empty:hidden"
                >
                    {data?.hits.map((hit) => (
                        <div
                            role="option"
                            id={'result-' + hit.number}
                            key={hit.number}
                            aria-selected={hit.number === active}
                            className={cn(
                                'group/option grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-start gap-x-[21px] rounded-button px-4 py-3.5 leading-[1.35] wrap-anywhere aria-selected:bg-sky max-md:block max-md:px-3 max-md:py-[13px]',
                                !selected && 'max-md:aria-selected:bg-transparent',
                            )}
                            onPointerMove={(e) => {
                                if (e.pointerType === 'mouse' && hit.number !== active && (e.movementX || e.movementY))
                                    select({ number: hit.number });
                            }}
                            onClick={() => open(hit.number)}
                        >
                            <ResultText hit={hit} terms={terms} space={data.spaces[hit.space].name} />
                        </div>
                    ))}
                </div>
            </div>
            {hits.length > 0 && (
                <footer
                    aria-hidden
                    className="flex shrink-0 gap-5 border-t border-rule px-6 py-3 text-[13px] text-sub max-md:hidden [&_kbd]:mr-1 [&_kbd]:font-semibold [&_kbd]:text-ink"
                >
                    <span>
                        <kbd>↑ ↓</kbd> {copy.searchChoose}
                    </span>
                    <span>
                        <kbd>Enter</kbd> {copy.openNote}
                    </span>
                    <span className="ml-auto">
                        <kbd>Esc</kbd> {copy.close}
                    </span>
                </footer>
            )}
        </>
    );
}

const ResultText = memo(function ResultText({ hit, terms, space }: { hit: Hit; terms: string[]; space: string }) {
    const { copy } = useLocale();
    function mark(text: string) {
        return text.split(/([\p{L}\p{M}\p{N}]+)/gu).map((word, i) =>
            i % 2 && terms.some((term) => fold(word).startsWith(term)) ? (
                <mark className="bg-transparent font-extrabold text-shade" key={i}>
                    {word}
                </mark>
            ) : (
                word
            ),
        );
    }

    return (
        <>
            <div>
                <strong className="text-[17px] font-bold tracking-[-0.01em] text-pretty md:group-aria-selected/option:text-deep">
                    {mark(hit.title || copy.untitled)}
                </strong>
                {hit.excerpt && <p className="mt-1 text-[15px] text-wrap">{mark(hit.excerpt)}</p>}
                {hit.tags.length > 0 && (
                    <p className="mt-1 text-[15px]">
                        {copy.cardTag} · {mark(hit.tags.join(', '))}
                    </p>
                )}
            </div>
            <div className="flex max-w-48 flex-col gap-1 text-right text-[14px] font-medium text-sub max-md:mt-1 max-md:max-w-none max-md:flex-row max-md:flex-wrap max-md:gap-x-2.5 max-md:text-left">
                <span>{space}</span>
                <span>
                    <code>#{hit.number}</code>
                    {hit.finished && ' · ' + copy.searchDone}
                </span>
            </div>
        </>
    );
});

interface ReaderProps {
    number: number;
    back: () => void;
    close: () => void;
    data?: Preview | null;
    retry?: () => void;
    returning: boolean;
}

function Reader({ number, back, close, data, retry, returning }: ReaderProps) {
    const { copy } = useLocale();
    const headerRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => headerRef.current?.querySelector('button')?.focus(), []);
    return (
        <>
            <div className={cn(header, 'pl-3')} ref={headerRef}>
                <Button variant="link" className="px-2" onClick={back} aria-busy={returning}>
                    <Icon name="back" />
                    {copy.backToSearch}
                </Button>
                <IconButton className="ml-auto size-11" icon="close" label={copy.close} onClick={close} />
            </div>
            {data === null ? (
                <Failure message={copy.previewFailed} retry={retry} />
            ) : !data ? (
                <p role="status" className={status}>
                    {copy.searchingNotes}
                </p>
            ) : (
                <article className="min-h-0 overflow-y-auto px-[30px] pt-6 pb-12 wrap-anywhere max-md:px-[22px]">
                    <div className="flex flex-wrap items-center gap-3 text-[14px] font-medium text-sub">
                        <span>{data.space}</span>
                        <code>#{number}</code>
                        {data.finished && copy.searchDone}
                    </div>
                    <h2 className="mt-2 mb-4 text-[26px] leading-tight font-bold tracking-[-0.02em]">
                        <Link href={'/notes/' + number} onClick={close} className="hover:text-blue hover:underline">
                            {data.title || copy.untitled}
                        </Link>
                    </h2>
                    <Suspense fallback={<p>{copy.searchingNotes}</p>}>
                        <NoteBody note={data} />
                    </Suspense>
                    {data.tags.length > 0 && <p className="mt-7 text-[14px]">{data.tags.join(' · ')}</p>}
                </article>
            )}
        </>
    );
}

function Failure({ message, retry }: { message: string; retry?: () => void }) {
    const { copy } = useLocale();
    return (
        <div className="m-4 flex flex-wrap items-center gap-2">
            <Message problem className="min-w-48 flex-1">
                {message}
            </Message>
            {retry && <Button onClick={retry}>{copy.fileTryAgain}</Button>}
        </div>
    );
}
