import { useMemo, useRef, useState } from 'react';
import { AgentBadge, shortTime, fullTime } from '@/components/notes/Attribution';
import { CardAssignee, assigneeLabel } from '@/components/notes/CardAssignee';
import { CategoryIcon } from '@/components/notes/CardStateIcon';
import { Access } from '@/components/spaces/Access';
import { Button } from '@/components/ui/Button';
import { PaneEmptyState } from '@/components/ui/EmptyState';
import { Filter } from '@/components/ui/Filter';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { WorkNote } from './WorkNote';
import { useWork, type WorkRow } from './work';

function elapsed(at: string, format: Intl.RelativeTimeFormat, now: string) {
    const minutes = Math.floor((Date.now() - Date.parse(at)) / 60000);
    if (minutes < 1) return now;
    if (minutes < 60) return format.format(-minutes, 'minute');
    if (minutes < 1440) return format.format(-Math.floor(minutes / 60), 'hour');
    return format.format(-Math.floor(minutes / 1440), 'day');
}

const columns =
    'grid grid-cols-[minmax(0,1.95fr)_minmax(0,1.13fr)_minmax(0,1.07fr)_minmax(0,1.05fr)_6.1rem_14px] items-center gap-x-3 px-3.5';

function WorkItem({ row, open, format }: { row: WorkRow; open: () => void; format: Intl.RelativeTimeFormat }) {
    const { copy, locale } = useLocale();
    const titleId = `work-card-${row.number}`;
    const progress = row.category === 'in_progress';
    const category = progress ? copy.workInProgress : copy.workPending;
    return (
        <li className="border-b border-rule">
            <button
                type="button"
                onClick={open}
                aria-haspopup="dialog"
                aria-labelledby={titleId}
                aria-describedby={`${titleId}-assignee ${titleId}-state ${titleId}-assignment ${titleId}-age`}
                className={cn(
                    columns,
                    'relative w-full py-2 text-left text-[14px] leading-[1.3] hover:bg-tint focus-visible:-outline-offset-2 @min-[720px]:min-h-14',
                    '@max-[720px]:grid-cols-2 @max-[720px]:items-start @max-[720px]:gap-x-3 @max-[720px]:gap-y-1.5 @max-[720px]:px-3 @max-[720px]:py-2.5',
                )}
            >
                <span
                    id={titleId}
                    className="min-w-0 text-[16px] font-semibold wrap-anywhere @max-[720px]:col-span-2 @max-[720px]:pr-5"
                >
                    {row.title || copy.untitled}
                </span>
                <span
                    id={`${titleId}-assignee`}
                    className="flex min-w-0 items-center gap-1.5 font-medium wrap-anywhere"
                >
                    <span className="sr-only">{copy.cardAssignee} </span>
                    <CardAssignee assignee={row.assignee} lostAccess={false} view="list" />
                </span>
                <span id={`${titleId}-state`} className="flex min-w-0 items-start gap-1.5 [&>svg]:size-[18px]">
                    <CategoryIcon category={row.category} />
                    <span className="grid min-w-0 gap-0.5 wrap-anywhere">
                        <span className={cn('font-medium', progress ? 'text-blue' : 'text-sub')}>{category}</span>
                        {category !== row[locale] && <span className="text-[13px] text-sub">{row[locale]}</span>}
                    </span>
                </span>
                <span id={`${titleId}-assignment`} className="grid min-w-0 gap-0.5 text-sub">
                    <span className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 wrap-anywhere">
                        <span className="text-[13px] @min-[720px]:sr-only">{copy.workAssignedBy}</span>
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
                    className="grid min-w-0 gap-0.5 text-sub tabular-nums @max-[720px]:text-[13px]"
                >
                    <span className="@min-[720px]:sr-only">{copy.lastChange}</span>
                    <time dateTime={row.changed} title={fullTime(row.changed, locale)}>
                        {elapsed(row.changed, format, copy.justNow)}
                    </time>
                </span>
                <Icon
                    name="next"
                    className="size-3.5 text-sub @max-[720px]:absolute @max-[720px]:top-3.5 @max-[720px]:right-3"
                />
            </button>
        </li>
    );
}

export function WorkList({ person }: { person: number }) {
    const { copy, locale } = useLocale();
    const format = useMemo(() => new Intl.RelativeTimeFormat(locale, { style: 'narrow' }), [locale]);
    const { data, retry } = useWork(person);
    const [space, setSpace] = useState('');
    const [{ assignee, source }, setFilter] = useState<{
        assignee: string;
        source?: Pick<WorkRow, 'space' | 'assignee'>;
    }>({ assignee: 'mine' });
    const [reading, open] = useState<number>();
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
    const selected = reading === undefined ? undefined : matching.find((row) => row.number === reading);
    if (reading !== undefined && !selected) open(undefined);
    return (
        <div className="@container flex min-h-0 flex-1 flex-col overflow-auto">
            <div className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col px-4 pt-5 pb-5 md:px-8 md:pt-7">
                <header className="mb-4 flex flex-col gap-3 @min-[720px]:mb-5 @min-[720px]:flex-row @min-[720px]:items-center @min-[720px]:justify-between">
                    <h1>{copy.work}</h1>
                    {data && (
                        <div
                            ref={filters}
                            className="grid min-w-0 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 max-[365px]:grid-cols-1 @min-[720px]:w-[400px] @min-[720px]:grid-cols-2 [&>label]:min-w-0 [&>label]:justify-between [&>label]:border [&>label]:border-rule [&>label]:px-2 @min-[720px]:[&>label]:px-3"
                        >
                            <Filter label={copy.spaces} options={spaceOptions} value={space} onChange={setSpace} />
                            <Filter
                                label={copy.workAssignees}
                                options={memberOptions}
                                value={assignee}
                                onChange={selectAssignee}
                            />
                        </div>
                    )}
                </header>
                {data === undefined ? (
                    <p role="status" className="flex items-center gap-2 px-1 py-5">
                        <Icon name="spin" className="motion-safe:animate-spin size-4" />
                        {copy.loadingWork}
                    </p>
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
                                            {cards.map((row) => (
                                                <WorkItem
                                                    key={row.number}
                                                    row={row}
                                                    format={format}
                                                    open={() => open(row.number)}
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
                    close={() => open(undefined)}
                    onMissing={retry}
                />
            )}
        </div>
    );
}
