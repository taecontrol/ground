import { router } from '@inertiajs/react';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type Ref } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuAction, MenuDivider, MenuLink } from '@/components/ui/Menu';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, send, type Problem } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Locale, NoteFile, RemovedFile, ShownNote } from '@/types';
import { AgentBadge, clientName, fullTime, shortTime } from './Attribution';
import { dismiss, focused, remove, retry, useShelf, type Upload } from './uploads';

type Kept = NoteFile & { key: string; fresh: boolean };

export function useNoteFiles(number: number | null, stored: NoteFile[]) {
    const { copy } = useLocale();
    const shelf = useShelf(number);
    const [first] = useState(() => new Set(stored.map((file) => file.id)));
    const files: Kept[] = stored
        .filter((file) => !shelf.removing.includes(file.id))
        .map((file) => ({
            ...file,
            key: shelf.landed[file.id] ?? file.id,
            fresh: !first.has(file.id) && !(file.id in shelf.landed),
        }));
    const shown = new Set(files.map((file) => file.key));
    const arrived = files.findLast((file) => file.fresh && file.revision === 0);

    return {
        files,
        uploads: shelf.uploads.filter((upload) => !shown.has(upload.id)),
        focus: shelf.focus,
        said: shelf.said ? fill(copy[shelf.said.what], { name: shelf.said.name }) : '',
        arrival: arrived ? fill(copy.fileArrived, { who: arrived.by.name, name: arrived.name }) : '',
    };
}

function sizeOf(bytes: number, locale: Locale) {
    const megabytes = bytes / (1024 * 1024);
    const number = new Intl.NumberFormat(locale === 'es' ? 'es' : 'en-GB', {
        maximumFractionDigits: megabytes < 1 ? 0 : 1,
    });

    return megabytes < 1
        ? `${number.format(bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024)))} KB`
        : `${number.format(megabytes)} MB`;
}

const KINDS: Record<string, IconName> = {
    svg: 'picture',
    heic: 'picture',
    bmp: 'picture',
    tiff: 'picture',
    avif: 'picture',
    mp4: 'video',
    mov: 'video',
    webm: 'video',
    mkv: 'video',
    csv: 'sheet',
    xlsx: 'sheet',
    xls: 'sheet',
    ods: 'sheet',
    zip: 'archive',
    gz: 'archive',
    tar: 'archive',
    rar: 'archive',
    '7z': 'archive',
};

const kindOf = (name: string): IconName => KINDS[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'page';

function reveal(item: Element, edge: 'start' | 'nearest', smooth = edge === 'start') {
    const scroller = item.closest('[data-note-scroll]');
    if (!scroller) {
        return;
    }
    const box = item.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const above = box.top - view.top - 24;
    const below = box.bottom - view.bottom + 24;
    const by = edge === 'start' ? above : above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
    if (by !== 0) {
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        scroller.scrollTo({ top: scroller.scrollTop + by, behavior: smooth && !still ? 'smooth' : 'auto' });
    }
}

const ENDING = 4;
let ruler: CanvasRenderingContext2D | null = null;

function cutToFit(name: string, room: number, font: string) {
    ruler ??= document.createElement('canvas').getContext('2d');
    if (!ruler) {
        return name;
    }
    ruler.font = font;
    const fits = (text: string) => ruler!.measureText(text).width <= room;
    if (fits(name)) {
        return name;
    }
    const dot = name.lastIndexOf('.');
    const whole = dot > 0 && name.length - dot <= 6 ? dot : name.length;
    const kept = Math.min(ENDING, Math.floor(whole / 3));
    const stem = name.slice(0, whole - kept);
    const end = name.slice(whole - kept).trimStart();
    let low = 0;
    let high = stem.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (fits(`${stem.slice(0, middle).trimEnd()}…${end}`)) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }

    return `${stem.slice(0, low).trimEnd()}…${end}`;
}

function FileName({ name }: { name: string }) {
    const box = useRef<HTMLSpanElement>(null);
    const [shown, setShown] = useState(name);

    useLayoutEffect(() => {
        const element = box.current;
        if (!element) {
            return;
        }
        const measure = () => {
            const style = getComputedStyle(element);
            setShown(cutToFit(name, element.clientWidth, `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`));
        };
        measure();
        const watcher = new ResizeObserver(measure);
        watcher.observe(element);
        void document.fonts.ready.then(measure);
        return () => watcher.disconnect();
    }, [name]);

    return (
        <span
            ref={box}
            className="block min-w-0 overflow-hidden text-[15px] leading-snug font-medium whitespace-nowrap text-ink"
        >
            <span aria-hidden={shown !== name || undefined}>{shown}</span>
            {shown !== name && <span className="sr-only">{name}</span>}
        </span>
    );
}

export function FilesMention({ count, target }: { count: number; target: string }) {
    const { copy } = useLocale();
    if (count === 0) {
        return null;
    }

    return (
        <a
            href={`#${target}`}
            title={copy.goToFiles}
            className="absolute top-0 right-0 flex h-[1lh] items-center gap-1 rounded-small text-[14px] leading-snug font-semibold text-blue tabular-nums after:absolute after:-inset-x-3 after:-inset-y-3.5 hover:underline"
            onClick={(event) => {
                event.preventDefault();
                const section = document.getElementById(target);
                if (section) {
                    reveal(section, 'start');
                }
                section?.querySelector<HTMLElement>('[data-files-heading]')?.focus({ preventScroll: true });
            }}
        >
            <Icon name="clip" className="size-4" />
            <span aria-hidden="true">{count}</span>
            <span className="sr-only">{count === 1 ? copy.oneFile : fill(copy.manyFiles, { n: String(count) })}</span>
        </a>
    );
}

export function AddFileButton({ onPick, className }: { onPick: () => void; className?: string }) {
    const { copy } = useLocale();

    return (
        <Button
            variant="ghost"
            data-add-file=""
            className={cn('gap-1 px-2 hover:text-blue', className)}
            onClick={onPick}
        >
            <Icon name="clip" className="size-4" />
            {copy.addFile}
        </Button>
    );
}

export function FilePicker({ ref, onFiles }: { ref: Ref<HTMLInputElement>; onFiles: (files: File[]) => void }) {
    return (
        <input
            ref={ref}
            type="file"
            multiple
            hidden
            tabIndex={-1}
            onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                onFiles(files);
            }}
        />
    );
}

const slip =
    'group/slip relative flex min-h-16 min-w-0 items-center gap-3 rounded-field border border-rule bg-surface py-2 pr-1.5 pl-2';

function FileSlip({
    number,
    file,
    writable,
    onRemove,
}: {
    number: number;
    file: Kept;
    writable: boolean;
    onRemove: () => void;
}) {
    const { copy, locale } = useLocale();
    const url = `/notes/${number}/attachments/${file.id}`;
    const main = file.opens ? { target: '_blank', rel: 'noreferrer' } : { download: file.name };

    return (
        <>
            <a
                href={url}
                {...main}
                data-main=""
                title={`${file.name}\n${sizeOf(file.size, locale)} · ${file.by.name} · ${clientName(file.by, copy)} · ${fullTime(file.at, locale)}`}
                className="flex min-w-0 flex-1 items-center gap-3 outline-none after:absolute after:inset-[-1px] after:rounded-field focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus"
            >
                <span
                    className={cn(
                        'grid size-12 flex-none place-items-center overflow-hidden rounded-small',
                        file.picture ? 'bg-tint' : 'bg-sky text-blue',
                    )}
                >
                    {file.picture ? (
                        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                        <Icon name={kindOf(file.name)} className="size-[22px]" />
                    )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <FileName name={file.name} />
                    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-snug text-sub">
                        <span className="flex-none tabular-nums">{sizeOf(file.size, locale)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 wrap-anywhere">{file.by.name}</span>
                        <AgentBadge writer={file.by} />
                        <span aria-hidden="true">·</span>
                        <time dateTime={file.at} className="flex-none">
                            {shortTime(file.at, locale)}
                        </time>
                    </span>
                </span>
            </a>
            <div className="relative z-1 flex-none transition-opacity duration-150 has-[[aria-expanded=true]]:z-10 has-[[aria-expanded=true]]:opacity-100 motion-reduce:transition-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/slip:opacity-100 [@media(hover:hover)]:focus-within:opacity-100">
                <Menu id={`file-menu-${file.id}`} label={fill(copy.fileActions, { name: file.name })}>
                    {(choose) => (
                        <>
                            {file.opens && (
                                <MenuLink icon="open" href={url} onClick={choose(() => {})}>
                                    {copy.openFile}
                                </MenuLink>
                            )}
                            <MenuLink icon="download" href={url} download={file.name} onClick={choose(() => {})}>
                                {copy.downloadFile}
                            </MenuLink>
                            {writable && <MenuDivider />}
                            {writable && (
                                <MenuAction icon="trash" danger onClick={choose(onRemove)}>
                                    {copy.removeFile}
                                </MenuAction>
                            )}
                        </>
                    )}
                </Menu>
            </div>
        </>
    );
}

const ROUND = 2 * Math.PI * 9;

function Ring({ share }: { share: number }) {
    return (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="-rotate-90">
            <circle cx="12" cy="12" r="9" fill="none" stroke="var(--color-hover)" strokeWidth="2.4" />
            <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray={ROUND}
                strokeDashoffset={ROUND * (1 - share)}
                className="transition-[stroke-dashoffset] duration-200 motion-reduce:transition-none"
            />
        </svg>
    );
}

function UploadSlip({
    upload,
    writable,
    onRetry,
    onDismiss,
}: {
    upload: Upload;
    writable: boolean;
    onRetry: (event: MouseEvent<HTMLElement>) => void;
    onDismiss: (event: MouseEvent<HTMLElement>) => void;
}) {
    const { copy } = useLocale();
    const { name } = upload.file;
    const percent = Math.round(upload.sent * 100);
    const stopped = upload.state === 'too_large' || upload.state === 'failed';

    return (
        <>
            <span
                className={cn(
                    'grid size-12 flex-none place-items-center rounded-small',
                    stopped ? 'bg-blush text-red' : 'bg-tint text-blue',
                )}
            >
                {upload.state === 'sending' ? (
                    <span
                        role="progressbar"
                        aria-label={name}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percent}
                    >
                        <Ring share={upload.sent} />
                    </span>
                ) : (
                    <Icon name={stopped ? 'error' : 'clock'} className={cn('size-[22px]', !stopped && 'text-sub')} />
                )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <FileName name={name} />
                <span
                    className={cn('truncate text-[13px] leading-snug', stopped ? 'font-medium text-red' : 'text-sub')}
                >
                    {upload.state === 'sending' && fill(copy.fileSending, { p: String(percent) })}
                    {upload.state === 'waiting' && copy.fileWaiting}
                    {upload.state === 'too_large' && copy.fileTooLarge}
                    {upload.state === 'failed' && copy.fileNotSent}
                </span>
            </span>
            {stopped && (
                <span className="flex flex-none items-center">
                    {upload.state === 'failed' && writable && (
                        <Button
                            variant="ghost"
                            aria-label={fill(copy.fileTryAgainNamed, { name })}
                            className="px-2.5 text-blue hover:text-blue max-md:p-0"
                            onClick={onRetry}
                        >
                            <Icon name="retry" className="size-5 md:hidden" />
                            <span className="max-md:hidden">{copy.fileTryAgain}</span>
                        </Button>
                    )}
                    <IconButton
                        icon="close"
                        label={fill(copy.fileDismiss, { name })}
                        className="size-10 max-md:size-11"
                        onClick={onDismiss}
                    />
                </span>
            )}
        </>
    );
}

type Restoration = { file: RemovedFile; state: 'pending' | 'restored' | 'failed' | 'changed' | 'unconfirmed' };

interface SectionProps {
    number: number;
    id: string;
    files: Kept[];
    removed: RemovedFile[];
    uploads: Upload[];
    writable: boolean;
    focus: string | null;
    onPick: () => void;
    onProblem: (problem: Problem | null) => void;
}

const byKey = (key: string) => `[data-file="${CSS.escape(key)}"]`;

const landing = (item: Element | undefined) =>
    item ? (item.querySelector<HTMLElement>('[data-main]') ?? (item as HTMLElement)) : null;

export function FilesSection({
    number,
    id,
    files,
    removed,
    uploads,
    writable,
    focus,
    onPick,
    onProblem,
}: SectionProps) {
    const { copy, locale } = useLocale();
    const [result, setResult] = useState<Restoration>();
    const restored =
        result?.state === 'restored' &&
        files.find((file) => file.id === result.file.id && file.revision === result.file.revision + 1);
    const list = useRef<HTMLUListElement>(null);
    const sending = useRef(new Set<string>());

    useEffect(() => {
        const item = focus && list.current?.querySelector<HTMLElement>(byKey(focus));
        if (item) {
            item.focus({ preventScroll: true });
            reveal(item, 'nearest');
            focused(number);
        }
    }, [focus, number]);

    useLayoutEffect(() => {
        const before = sending.current;
        sending.current = new Set(uploads.map((upload) => upload.id));
        const active = document.activeElement;
        const item = active?.closest<HTMLElement>('[data-file]');
        if (
            item &&
            active === item &&
            before.has(item.dataset.file ?? '') &&
            !sending.current.has(item.dataset.file ?? '')
        ) {
            landing(item)?.focus({ preventScroll: true });
        }
    });

    const restoredKey = restored && restored.key;
    useLayoutEffect(() => {
        if (!restoredKey) return;
        const card = list.current?.querySelector<HTMLElement>(byKey(restoredKey));
        if (card && document.activeElement === document.body) {
            landing(card)?.focus({ preventScroll: true });
            reveal(card, 'nearest');
        }
    }, [restoredKey]);

    async function restore(file: RemovedFile) {
        if (result?.state === 'pending') return;
        setResult({ file, state: 'pending' });
        await send('put', `/notes/${number}/attachments/${file.id}`, { revision: file.revision });
        router.clearHistory();
        const fresh = await refresh<{ note: ShownNote | null }>(['note', 'notes', 'space']);
        const note = fresh?.note;
        if (note?.number !== number) {
            setResult({ file, state: 'unconfirmed' });
        } else if (note.files.some((item) => item.id === file.id && item.revision === file.revision + 1)) {
            setResult({ file, state: 'restored' });
        } else {
            const current = note.removed_files.find((item) => item.id === file.id);
            setResult({ file, state: current?.revision === file.revision ? 'failed' : 'changed' });
        }
    }

    if (files.length + uploads.length + removed.length === 0) {
        return null;
    }

    function focusBeside(item: Element | null | undefined) {
        const all = Array.from(list.current?.children ?? []);
        const rest = all.filter((other) => other !== item);
        const next = landing(rest[Math.min(all.indexOf(item as Element), rest.length - 1)]);
        (next ?? document.querySelector<HTMLElement>('[data-add-file]'))?.focus({ preventScroll: true });
    }

    return (
        <section id={id} aria-labelledby={`${id}-heading`} className="mt-10 border-t border-rule pt-6">
            <div className="mb-3 flex min-h-10 items-center justify-between gap-3">
                <h3
                    id={`${id}-heading`}
                    tabIndex={-1}
                    data-files-heading=""
                    className="flex items-baseline gap-2 rounded-small text-[18px] font-bold tracking-[-0.018em] outline-offset-4"
                >
                    {copy.files}
                    {files.length > 0 && (
                        <span className="text-[14px] font-medium tracking-normal text-sub tabular-nums">
                            {files.length}
                        </span>
                    )}
                </h3>
                {writable && <AddFileButton onPick={onPick} className="min-h-10 px-2.5" />}
            </div>
            <ul ref={list} className="grid grid-cols-1 gap-2 @min-[700px]:grid-cols-2">
                {[
                    ...files.map((file) => (
                        <li
                            key={file.key}
                            data-file={file.key}
                            tabIndex={-1}
                            className={cn(
                                slip,
                                'hover:border-edge hover:bg-tint',
                                file.fresh && 'motion-safe:animate-[changed_7s_ease-out_both]',
                            )}
                        >
                            <FileSlip
                                number={number}
                                file={file}
                                writable={writable}
                                onRemove={() => {
                                    focusBeside(list.current?.querySelector(byKey(file.key)));
                                    void remove(number, file).then(onProblem);
                                }}
                            />
                        </li>
                    )),
                    ...uploads.map((upload) => (
                        <li
                            key={upload.id}
                            data-file={upload.id}
                            tabIndex={-1}
                            className={cn(
                                slip,
                                (upload.state === 'too_large' || upload.state === 'failed') && 'border-blush',
                            )}
                        >
                            <UploadSlip
                                upload={upload}
                                writable={writable}
                                onRetry={(event) => {
                                    event.currentTarget.closest('li')?.focus({ preventScroll: true });
                                    retry(number, upload.id);
                                }}
                                onDismiss={(event) => {
                                    focusBeside(event.currentTarget.closest('li'));
                                    dismiss(number, upload.id);
                                }}
                            />
                        </li>
                    )),
                ]}
            </ul>
            <div role="status" className="mt-2 flex min-w-0 items-center gap-1.5 text-[14px] text-sub empty:hidden">
                {restored && (
                    <>
                        <Icon name="check" className="mt-0.5 size-4 self-start text-blue" />
                        <span className="wrap-anywhere">
                            {fill(copy.fileRestored, { name: restored.name })} · {sizeOf(restored.size, locale)}
                        </span>
                    </>
                )}
            </div>
            {result?.state === 'unconfirmed' && (
                <div role="alert" className="mt-2 text-[14px] text-red">
                    {copy.unconfirmed}
                </div>
            )}
            {result?.state === 'changed' && (
                <div role="alert" className="mt-2 text-[14px] text-red">
                    {copy.fileRemovedAgain}
                </div>
            )}
            {removed.length > 0 && (
                <RemovedFiles
                    id={id + '-removed'}
                    files={removed}
                    writable={writable}
                    onRestore={restore}
                    result={result}
                />
            )}
        </section>
    );
}

function RemovedFiles({
    id,
    files,
    writable,
    onRestore,
    result,
}: {
    id: string;
    files: RemovedFile[];
    writable: boolean;
    onRestore: (file: RemovedFile) => void;
    result?: Restoration;
}) {
    const { copy, locale } = useLocale();
    const [open, setOpen] = useState(false);
    const toggle = useRef<HTMLButtonElement>(null);
    const tray = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (open && tray.current && document.activeElement && tray.current.contains(document.activeElement))
            reveal(tray.current, 'nearest', true);
    }, [open, result?.state]);

    return (
        <div
            ref={tray}
            className="mt-3"
            onKeyDown={(event) => {
                if (open && event.key === 'Escape') {
                    event.preventDefault();
                    setOpen(false);
                    toggle.current?.focus();
                }
            }}
        >
            <Button
                ref={toggle}
                variant="ghost"
                className="-ml-2 scroll-my-3 gap-2 px-2 hover:text-blue aria-expanded:text-ink"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen(!open)}
            >
                <Icon
                    name="next"
                    className={cn(
                        'transition-transform duration-150 motion-reduce:transition-none',
                        open && 'rotate-90',
                    )}
                />
                {copy.removedFiles}
                <span className="text-sub tabular-nums">{files.length}</span>
            </Button>
            <ul id={id} hidden={!open} className="divide-y divide-rule">
                {files.map((file) => {
                    const error =
                        result?.state === 'failed' &&
                        result.file.id === file.id &&
                        result.file.revision === file.revision;
                    const when = fullTime(file.at, locale);
                    const label = error ? copy.fileTryAgain : copy.restore;
                    const size = sizeOf(file.size, locale);
                    return (
                        <li key={file.id} className="flex items-center gap-3 py-3">
                            <Icon name={kindOf(file.name)} className="size-5 text-sub @max-[420px]:hidden" />
                            <div className="min-w-0 flex-1">
                                <div className="text-[15px] leading-snug text-pretty wrap-anywhere">
                                    <span className="font-medium">{file.name}</span>{' '}
                                    <span className="ml-1 text-[13px] whitespace-nowrap text-sub tabular-nums">
                                        {size}
                                    </span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-snug text-sub">
                                    <span>{fill(copy.fileRemovedBy, { who: file.by.name })}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">{when}</span>
                                </div>
                                {error && (
                                    <div role="alert" className="mt-1 text-[14px] text-red">
                                        {copy.fileRestoreFailed}
                                    </div>
                                )}
                            </div>
                            {writable && (
                                <Button
                                    variant="link"
                                    aria-label={[label + ' ' + file.name, size, file.by.name, when].join(', ')}
                                    disabled={result?.state === 'pending'}
                                    focusableWhenDisabled
                                    aria-busy={result?.state === 'pending' && result.file.id === file.id}
                                    onClick={() => onRestore(file)}
                                >
                                    <Icon name={error ? 'retry' : 'undo'} />
                                    {label}
                                </Button>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export function DropVeil() {
    const { copy } = useLocale();

    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 bg-surface p-3 motion-safe:animate-[veil_120ms_ease-out_both] [@media(pointer:coarse)]:hidden"
        >
            <div className="grid size-full place-items-center rounded-pane border-2 border-dashed border-blue bg-sky">
                <div className="flex flex-col items-center gap-3 text-center">
                    <span className="grid size-14 place-items-center rounded-field bg-surface text-blue shadow-[0_8px_26px_#152a501c]">
                        <Icon name="clip" className="size-7" />
                    </span>
                    <span className="text-[20px] font-bold tracking-[-0.02em] text-ink">{copy.dropToAttach}</span>
                    <span className="text-[15px] text-sub">{copy.dropLimit}</span>
                </div>
            </div>
        </div>
    );
}
