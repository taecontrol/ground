import { Link } from '@inertiajs/react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { inSpace, useKeptPlace } from '@/lib/keptPlace';
import type { NoteRow } from '@/types';
import { AgentBadge, clientName, fullTime, shortTime, GuideMark } from './Attribution';
import { useFailing } from './saving';

const ROW_TAGS = 2;

interface Props {
    space: string;
    rows: NoteRow[];
    active: number | null;
    split: boolean;
    action?: ReactNode;
    notice: ReactNode;
}

export function NoteList({ space, rows, active, split, action, notice }: Props) {
    const { copy } = useLocale();
    const pane = useRef<HTMLElement>(null);
    const list = useRef<HTMLOListElement>(null);
    const failing = useFailing();
    useKeptPlace(list, inSpace(space, 'notes'));

    useLayoutEffect(() => {
        if (active !== null) {
            pane.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
        }
    }, [active]);

    return (
        <section
            ref={pane}
            aria-label={copy.notes}
            className={cn(
                '@container flex min-h-0 min-w-0 flex-1 flex-col',
                split && 'w-[clamp(310px,31%,410px)] flex-none border-r border-rule max-[1090px]:hidden',
            )}
        >
            {split && (
                <div className="flex flex-none items-center justify-between gap-2 px-7 py-4 @max-[780px]:px-5 @max-[780px]:py-3">
                    <h2 className="flex items-baseline gap-2 text-[21px] font-bold tracking-[-0.025em]">
                        {copy.notes}
                        <span className="text-[15px] font-medium tracking-normal text-sub">{rows.length}</span>
                    </h2>
                    {action}
                </div>
            )}
            {notice}
            <ol ref={list} className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 @max-[780px]:px-2">
                {rows.map((row) => (
                    <li key={row.number}>
                        <Row row={row} active={active === row.number} failing={failing.includes(row.number)} />
                    </li>
                ))}
            </ol>
        </section>
    );
}

function Row({ row, active, failing }: { row: NoteRow; active: boolean; failing: boolean }) {
    const { copy, locale } = useLocale();
    const title = row.title.trim() || copy.untitled;
    const fresh = row.fresh && !failing;
    const shownTags = row.tags.slice(0, ROW_TAGS);

    return (
        <Link
            href={`/notes/${row.number}`}
            as="button"
            prefetch
            preserveState
            preserveScroll
            data-row={row.number}
            aria-current={active ? 'page' : undefined}
            className={cn(
                pressable,
                'group relative grid min-h-[50px] w-full grid-cols-[64px_1fr_minmax(0,236px)_190px_minmax(74px,auto)] items-center gap-3 px-3 text-left text-[15px] font-normal hover:bg-tint focus-visible:-outline-offset-3',
                'after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:border-b after:border-rule/65',
                '@max-[958px]:grid-cols-[56px_1fr_minmax(0,150px)_minmax(68px,auto)] @max-[780px]:min-h-[68px] @max-[780px]:grid-cols-[auto_1fr_auto] @max-[780px]:gap-x-2 @max-[780px]:gap-y-1 @max-[780px]:py-2.5',
                active && 'bg-sky after:border-transparent hover:bg-sky',
            )}
            onClick={(event) => {
                if (active) {
                    event.preventDefault();
                }
            }}
        >
            <code className={cn('text-[13px] text-sub @max-[780px]:row-start-2', active && 'text-blue')}>
                {row.number}
            </code>
            <span className="flex min-w-0 items-center gap-2 @max-[780px]:col-span-full @max-[780px]:row-start-1">
                <span
                    className={cn(
                        'min-w-0 truncate text-[16px] font-semibold tracking-[-0.012em] group-hover:text-blue',
                        active && 'text-blue',
                    )}
                >
                    {title}
                </span>
                {row.files > 0 && (
                    <span className="flex flex-none items-center gap-0.5 text-[13px] font-medium text-sub tabular-nums">
                        <Icon name="clip" className="size-3.5" />
                        <span aria-hidden="true">{row.files}</span>
                        <span className="sr-only">
                            {row.files === 1 ? copy.oneFile : fill(copy.manyFiles, { n: String(row.files) })}
                        </span>
                    </span>
                )}
                {row.guide && <GuideMark />}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-sub @max-[958px]:hidden">
                {shownTags.map((tag) => (
                    <span key={tag} className="truncate rounded-small bg-tint px-2 py-1">
                        {tag}
                    </span>
                ))}
                {row.tags.length > shownTags.length && (
                    <span className="flex-none">+{row.tags.length - shownTags.length}</span>
                )}
            </span>
            <span
                title={`${row.by.name} · ${clientName(row.by, copy)}`}
                className={cn(
                    'flex min-w-0 items-center gap-1.5 text-[14px] text-sub @max-[780px]:row-start-2 @max-[780px]:text-[13px]',
                    fresh && 'font-medium text-blue',
                )}
            >
                {fresh && <Icon name="history" className="size-4 flex-none" />}
                <span className="truncate">{row.by.name}</span>
                <AgentBadge writer={row.by} />
                {fresh && (
                    <>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 shrink-[4] truncate">{clientName(row.by, copy)}</span>
                    </>
                )}
            </span>
            {failing ? (
                <span className="text-right text-[14px] font-medium whitespace-nowrap text-red @max-[780px]:row-start-2 @max-[780px]:text-[13px]">
                    {copy.notSaved}
                </span>
            ) : (
                <time
                    title={fullTime(row.at, locale)}
                    dateTime={row.at}
                    className={cn(
                        'text-right text-[14px] whitespace-nowrap text-sub @max-[780px]:row-start-2 @max-[780px]:text-[13px]',
                        fresh && 'font-medium text-blue',
                    )}
                >
                    {shortTime(row.at, locale)}
                </time>
            )}
        </Link>
    );
}
