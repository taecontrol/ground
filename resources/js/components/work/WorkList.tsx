import { NoteTitle } from '@/components/notes/NoteTitle';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AgentBadge, shortTime, fullTime } from '@/components/notes/Attribution';
import { CardAssignee, assigneeLabel } from '@/components/notes/CardAssignee';
import { CategoryIcon } from '@/components/notes/CardStateIcon';
import { Access } from '@/components/spaces/Access';
import { Button } from '@/components/ui/Button';
import { PaneEmptyState } from '@/components/ui/EmptyState';
import { Filter } from '@/components/ui/Filter';
import { Icon } from '@/components/ui/Icon';
import { Loading } from '@/components/ui/Loading';
import { Message } from '@/components/ui/Message';
import { GridRow } from '@/components/ui/Row';
import { useLocale } from '@/i18n/locale';
import { useDetail } from '@/lib/detail';
import { cn } from '@/lib/cn';
import { useKeptPlace } from '@/lib/keptPlace';
import { WorkNote } from './WorkNote';
import { useWork, type Work, type WorkRow } from './work';

function elapsed(at: string, format: Intl.RelativeTimeFormat, now: string) {
    const minutes = Math.floor((Date.now() - Date.parse(at)) / 60000);
    if (minutes < 1) return now;
    if (minutes < 60) return format.format(-minutes, 'minute');
    if (minutes < 1440) return format.format(-Math.floor(minutes / 60), 'hour');
    return format.format(-Math.floor(minutes / 1440), 'day');
}

const columns =
    'grid grid-cols-[minmax(0,1.95fr)_minmax(0,1.13fr)_minmax(0,1.07fr)_minmax(0,1.05fr)_6.1rem_14px] items-center gap-x-3 px-3.5';

function WorkItem({
    row,
    open,
    format,
    startsGroup,
}: {
    row: WorkRow;
    startsGroup: boolean;
    open: () => void;
    format: Intl.RelativeTimeFormat;
}) {
    const { copy, locale } = useLocale();
    const titleId = `work-card-${row.number}`;
    const progress = row.category === 'in_progress';
    const category = progress ? copy.workInProgress : copy.workPending;
    return (
        <GridRow
            heading={
                startsGroup && (
                    <h3
                        className={cn(
                            'flex items-center gap-1.5 px-3 pt-4 text-[14px] font-semibold [&>svg]:size-[18px]',
                            progress ? 'text-blue' : 'text-sub',
                        )}
                    >
                        <CategoryIcon category={row.category} />
                        {category}
                    </h3>
                )
            }
            onClick={open}
            aria-haspopup="dialog"
            aria-labelledby={titleId}
            aria-describedby={`${titleId}-assignee ${titleId}-state ${titleId}-assignment ${titleId}-age`}
            className={columns}
        >
            <span id={titleId} className="min-w-0 text-[16px] font-semibold wrap-anywhere @max-[720px]:leading-snug">
                <NoteTitle number={row.number} title={row.title} />
            </span>
            <span className="contents @max-[720px]:flex @max-[720px]:flex-wrap @max-[720px]:items-center @max-[720px]:gap-x-[19px] @max-[720px]:gap-y-1 @max-[720px]:overflow-clip">
                <span
                    id={`${titleId}-assignee`}
                    className="flex min-w-0 items-center gap-1.5 font-medium wrap-anywhere"
                >
                    <span className="sr-only">{copy.cardAssignee} </span>
                    <CardAssignee assignee={row.assignee} lostAccess={false} view="list" />
                </span>
                <span
                    id={`${titleId}-state`}
                    className="flex min-w-0 items-start gap-1.5 @max-[720px]:contents [&>svg]:size-[18px] @max-[720px]:[&>svg]:hidden"
                >
                    <CategoryIcon category={row.category} />
                    <span className="grid min-w-0 gap-0.5 wrap-anywhere @max-[720px]:contents">
                        <span className={cn('font-medium @max-[720px]:sr-only', progress ? 'text-blue' : 'text-sub')}>
                            {category}
                        </span>
                        {category !== row[locale] && (
                            <span className="relative min-w-0 text-sub @min-[720px]:text-[13px]">
                                <span aria-hidden="true" className="absolute -left-3 @min-[720px]:hidden">
                                    ·
                                </span>
                                {row[locale]}
                            </span>
                        )}
                    </span>
                </span>
                <span id={`${titleId}-assignment`} className="grid min-w-0 gap-0.5 text-sub @max-[720px]:hidden">
                    <span className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 wrap-anywhere">
                        <span className="sr-only">{copy.workAssignedBy}</span>
                        <span>{row.by.name}</span>
                        <AgentBadge writer={row.by} />
                    </span>
                    <time
                        className="text-[13px] tabular-nums"
                        dateTime={row.assigned}
                        title={fullTime(row.assigned, locale)}
                    >
                        {shortTime(row.assigned, locale)}
                    </time>
                </span>
                <span
                    id={`${titleId}-age`}
                    className="grid min-w-0 gap-0.5 text-sub tabular-nums @max-[720px]:ml-auto @max-[720px]:text-[13px]"
                >
                    <span className="sr-only">{copy.lastChange}</span>
                    <time dateTime={row.changed} title={fullTime(row.changed, locale)}>
                        {elapsed(row.changed, format, copy.justNow)}
                    </time>
                </span>
            </span>
        </GridRow>
    );
}

export function WorkList({ person, initial, awaited }: { person: number; initial?: Work; awaited?: boolean }) {
    const { copy, locale } = useLocale();
    const format = useMemo(() => new Intl.RelativeTimeFormat(locale, { style: 'narrow' }), [locale]);
    const { data, retry } = useWork(person, initial, awaited);
    const place = useRef<HTMLDivElement>(null);
    const [compact, setCompact] = useState<boolean>();
    useLayoutEffect(() => {
        const pane = place.current!;
        const measure = () => setCompact(pane.clientWidth < 720);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(pane);
        return () => observer.disconnect();
    }, []);
    useKeptPlace(place, data && compact !== undefined ? 'work' : null);
    const [space, setSpace] = useState('');
    const [{ assignee, source }, setFilter] = useState<{
        assignee: string;
        source?: Pick<WorkRow, 'space' | 'assignee'>;
    }>({ assignee: 'mine' });
    const { detail, show, hide, drop } = useDetail('card');
    const filters = useRef<HTMLDivElement>(null);
    const rows = data?.rows ?? [];
    const spaces = (data?.spaces ?? []).toSorted((a, b) => a.name.localeCompare(b.name, locale));
    const names = Map.groupBy(spaces, (space) => space.name);
    const spaceOptions = new Map(
        spaces.map((s) => [s.id, names.get(s.name)!.length > 1 && s.purpose ? s.name + ' · ' + s.purpose : s.name]),
    );
    const memberOptions = new Map([
        ['mine', copy.meAndAgents],
        [String(person), copy.workMe],
        ['agents', copy.myAgents],
    ]);
    for (const { assignee: member } of rows) {
        if (member.id !== person) memberOptions.set(String(member.id), assigneeLabel(member, copy));
    }
    if (data && space && !spaceOptions.has(space)) setSpace('');
    if (data && source && !memberOptions.has(assignee)) {
        if (spaceOptions.has(source.space)) memberOptions.set(assignee, assigneeLabel(source.assignee, copy));
        else setFilter({ assignee: 'mine' });
    }
    function selectAssignee(value: string) {
        const row = rows.find((row) => String(row.assignee.id) === value);
        setFilter({ assignee: value, source: row && { space: row.space, assignee: row.assignee } });
    }
    const matching = rows.filter((row) => {
        if (space && row.space !== space) return false;
        if (assignee === 'mine') return row.assignee.id === person || row.own_agent;
        if (assignee === 'agents') return row.own_agent;
        return !assignee || String(row.assignee.id) === assignee;
    });
    const groups = Map.groupBy(matching, (row) => row.space);
    const selected = rows.find((row) => String(row.number) === detail);
    const lost = !!data && detail !== null && !selected;
    useEffect(() => {
        if (lost) drop();
    }, [lost, drop]);
    return (
        <div ref={place} className="@container flex min-h-0 flex-1 flex-col overflow-auto">
            <div className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col px-4 pt-2.5 pb-5 md:px-8 md:pt-7">
                <header className="mb-4 flex flex-col gap-3 max-md:mb-2 max-md:gap-1.5 @min-[720px]:mb-5 @min-[720px]:min-h-11 @min-[720px]:flex-row @min-[720px]:items-center @min-[720px]:justify-between">
                    <h1 className="max-md:text-[24px]">{copy.work}</h1>
                    {data && (
                        <div
                            ref={filters}
                            className="grid min-w-0 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 max-[365px]:grid-cols-1 @min-[720px]:w-[400px] @min-[720px]:grid-cols-2"
                        >
                            <Filter
                                variant="outline"
                                label={copy.spaces}
                                options={spaceOptions}
                                value={space}
                                onChange={setSpace}
                            />
                            <Filter
                                variant="outline"
                                label={copy.workAssignees}
                                options={memberOptions}
                                value={assignee}
                                onChange={selectAssignee}
                            />
                        </div>
                    )}
                </header>
                {data === undefined ? (
                    <Loading shape="work" className="max-md:-mt-0.5" />
                ) : data === null ? (
                    <div className="mt-2 grid max-w-md justify-items-start gap-3">
                        <Message problem className="w-full">
                            {copy.workFailed}
                        </Message>
                        <Button type="button" variant="outline" onClick={retry}>
                            <Icon name="retry" />
                            {copy.retryCard}
                        </Button>
                    </div>
                ) : matching.length > 0 ? (
                    <div>
                        <div
                            aria-hidden="true"
                            className={cn(columns, 'mb-1 text-[13px] font-medium text-sub @max-[720px]:hidden')}
                        >
                            <span>{copy.card}</span>
                            <span>{copy.cardAssignee}</span>
                            <span>{copy.cardState}</span>
                            <span>{copy.workAssignedBy}</span>
                            <span>{copy.lastChange}</span>
                        </div>
                        <div className="space-y-3">
                            {spaces.map((item) => {
                                const cards = groups.get(item.id);
                                if (!cards) return null;
                                const ordered = compact
                                    ? [
                                          ...cards.filter((row) => row.category === 'in_progress'),
                                          ...cards.filter((row) => row.category === 'pending'),
                                      ]
                                    : cards;
                                return (
                                    <section key={item.id} aria-labelledby={`work-space-${item.id}`}>
                                        <h2
                                            id={`work-space-${item.id}`}
                                            className="flex min-h-8 items-center gap-2 rounded-small bg-tint px-3.5 py-1.5 text-[15px] leading-tight font-semibold wrap-anywhere @max-[720px]:px-3 @max-[720px]:py-2"
                                        >
                                            <Access compact visibility={item.visibility} />
                                            <span className="min-w-0">{spaceOptions.get(item.id)}</span>
                                        </h2>
                                        <ul>
                                            {ordered.map((row, index) => (
                                                <WorkItem
                                                    key={row.number}
                                                    row={row}
                                                    format={format}
                                                    open={() => show(row.number)}
                                                    startsGroup={
                                                        !!compact && ordered[index - 1]?.category !== row.category
                                                    }
                                                />
                                            ))}
                                        </ul>
                                    </section>
                                );
                            })}
                        </div>
                    </div>
                ) : rows.length ? (
                    <div className="grid justify-items-center gap-2 py-12 text-center @min-[720px]:mt-5">
                        <p role="status">{copy.noMatchingCards}</p>
                        <Button
                            type="button"
                            variant="link"
                            onClick={() => {
                                setSpace('');
                                selectAssignee('');
                                filters.current?.querySelector('select')?.focus();
                            }}
                        >
                            {copy.clearFilters}
                        </Button>
                    </div>
                ) : (
                    <PaneEmptyState sheets={1} title={copy.workEmpty} />
                )}
            </div>
            {selected && (
                <WorkNote
                    key={selected.number}
                    row={selected}
                    space={spaceOptions.get(selected.space)!}
                    close={hide}
                    onMissing={retry}
                />
            )}
        </div>
    );
}
