import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Filters, Query, Results } from './search';

interface Props {
    query: Query;
    choices?: Results | null;
    expanded: boolean;
    toggle: () => void;
    change: (query: Query) => void;
    clear: () => void;
}

const field =
    'mt-1 block h-10 w-full min-w-0 rounded-small border border-edge bg-white px-2.5 text-[15px] font-normal text-ink hover:border-sub focus-visible:outline-blue max-md:h-11 max-md:px-1.5 max-md:text-[16px]';

export function SearchFilters({ query, choices, expanded, toggle, change, clear }: Props) {
    const { copy, locale } = useLocale();
    const spaces = Object.entries(choices?.spaces ?? {}).toSorted((a, b) => a[1].name.localeCompare(b[1].name, locale));
    const states = choices?.spaces[query.space ?? '']?.states ?? [];
    const assignees = Object.values(choices?.assignees ?? {}).toSorted((a, b) => a.name.localeCompare(b.name, locale));
    const options = {
        space: spaces.map(([id, s]) => [
            id,
            spaces.some(([other, p]) => other !== id && p.name === s.name) && s.purpose
                ? s.name + ' · ' + s.purpose
                : s.name,
        ]),
        tag: (choices?.tags ?? []).map((tag) => [tag, tag]),
        state: [
            ['pending', copy.searchPending],
            ['finished', copy.searchFinished],
            ...states.map((s) => [String(s.id), s[locale]]),
        ],
        assignee: assignees.map((member) => [
            String(member.id),
            member.kind === 'agent' ? copy.agentBadge + ' · ' + member.name : member.name,
        ]),
    };
    const labels = { space: copy.searchSpace, tag: copy.cardTag, state: copy.cardState, assignee: copy.cardAssignee };
    const keys = ['space', 'tag', 'state', 'assignee'] as const;
    const invalid = query.from && query.to && query.from > query.to;
    const missing = (key: (typeof keys)[number]) => query[key] && !options[key].some(([id]) => id === query[key]);
    const active = [
        ...keys.map((key) => query[key] && (options[key].find(([id]) => id === query[key])?.[1] ?? labels[key])),
        query.from && copy.searchFrom + ' ' + query.from,
        query.to && copy.searchTo + ' ' + query.to,
        query.reference,
    ].filter(Boolean);
    function set(key: keyof Filters, value: string) {
        const next = { ...query, [key]: value || undefined };
        if (key === 'space' && query.state && !['pending', 'finished'].includes(query.state)) next.state = undefined;
        change(next);
    }
    return (
        <>
            <div className="flex items-center justify-between px-3.5 py-1 max-md:px-2.5">
                <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={expanded}
                    aria-controls="search-filters"
                    className={cn(
                        'gap-1 px-2.5 text-[15px] max-md:min-h-11',
                        (expanded || active.length > 0) && 'text-blue',
                    )}
                    onClick={toggle}
                >
                    {copy.searchFilters}
                    <Icon name="expand" className={cn('size-4', expanded && 'rotate-180')} />
                </Button>
                {active.length > 0 && (
                    <Button variant="link" size="sm" className="px-2.5 text-[15px] max-md:min-h-11" onClick={clear}>
                        {copy.clearFilters}
                    </Button>
                )}
            </div>
            {!expanded && active.length > 0 && (
                <p className="px-[22px] pb-3 text-[14px] wrap-anywhere">{active.join(' · ')}</p>
            )}
            <div
                id="search-filters"
                hidden={!expanded}
                className="grid grid-cols-4 gap-3 border-b border-rule px-[22px] pb-[18px] text-[14px] font-semibold text-sub max-md:grid-cols-2 max-md:px-[18px] max-[365px]:grid-cols-1"
            >
                {keys.map((key) => (
                    <label key={key} className="min-w-0">
                        {labels[key]}
                        <select
                            value={query[key] ?? ''}
                            onChange={(e) => set(key, e.target.value)}
                            className={cn(field, 'cursor-pointer', query[key] && 'border-blue bg-tint text-blue')}
                        >
                            <option value="">{key === 'tag' ? copy.searchAllTags : copy.searchAll}</option>
                            {missing(key) && (
                                <option value={query[key]} disabled>
                                    —
                                </option>
                            )}
                            {options[key].map(([id, name]) => (
                                <option value={id} key={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </label>
                ))}
                <fieldset className="col-span-2 min-w-0 max-[365px]:col-span-1">
                    <legend>{copy.cardDue}</legend>
                    <div className="grid grid-cols-2 gap-3 max-[365px]:grid-cols-1">
                        {(['from', 'to'] as const).map((key) => (
                            <label className="min-w-0" key={key}>
                                <span className="sr-only">{key === 'from' ? copy.searchFrom : copy.searchTo}</span>
                                <input
                                    type="date"
                                    value={query[key] ?? ''}
                                    className={cn(field, 'px-1.5 tabular-nums')}
                                    aria-invalid={Boolean(invalid)}
                                    onChange={(e) => set(key, e.target.value)}
                                />
                            </label>
                        ))}
                    </div>
                    {invalid && (
                        <p role="alert" className="mt-1 text-red">
                            {copy.searchRange}
                        </p>
                    )}
                </fieldset>
                <label className="col-span-2 min-w-0 max-[365px]:col-span-1">
                    {copy.cardReference}
                    <input
                        className={field}
                        type="text"
                        spellCheck={false}
                        autoComplete="off"
                        maxLength={2048}
                        value={query.reference ?? ''}
                        onChange={(e) => set('reference', e.target.value)}
                    />
                </label>
            </div>
        </>
    );
}
