import { AgentBadge } from '@/components/notes/Attribution';
import { dueDate } from '@/components/notes/CardHistory';
import { CardStateIcon } from '@/components/notes/CardStateIcon';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Filter } from '@/components/ui/Filter';
import { useLocale } from '@/i18n/locale';
import type { CardState, NoteRow } from '@/types';

export interface Filters {
    assignee?: { id: string; name: string };
    state?: string;
    tag?: string;
}

interface Props {
    notes: NoteRow[];
    states: CardState[];
    filters: Filters;
    setFilters: (filters: Filters) => void;
    openNote: (number: number) => void;
}

export function CardFilters({ notes, states, filters, setFilters }: Omit<Props, 'openNote'>) {
    const { copy, locale } = useLocale();
    const people = new Map<string, string>();
    const tags = new Map<string, string>();
    const columns = new Map(states.map((state) => [String(state.id), state[locale]]));
    for (const row of notes) {
        const card = row.card.value;
        if (!card) continue;
        people.set(
            String(card.assignee.id),
            card.assignee.kind === 'agent' ? card.assignee.name + ' · ' + copy.agentBadge : card.assignee.name,
        );
        for (const tag of row.tags) tags.set(tag, tag);
    }
    if (filters.assignee && !people.has(filters.assignee.id)) people.set(filters.assignee.id, filters.assignee.name);
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 @max-[900px]:order-last @max-[900px]:-ml-2 @max-[900px]:w-full @min-[900px]:flex-1 @min-[900px]:before:mr-2 @min-[900px]:before:h-6 @min-[900px]:before:border-l @min-[900px]:before:border-rule">
            <Filter
                label={copy.cardAssignee}
                value={filters.assignee?.id}
                options={people}
                onChange={(id) => setFilters({ ...filters, assignee: id ? { id, name: people.get(id)! } : undefined })}
            />
            <Filter
                label={copy.cardState}
                value={filters.state}
                options={columns}
                onChange={(state) => setFilters({ ...filters, state })}
            />
            <Filter
                label={copy.cardTag}
                value={filters.tag}
                options={tags}
                onChange={(tag) => setFilters({ ...filters, tag })}
            />
            {(filters.assignee || filters.state || filters.tag) && (
                <Button
                    variant="link"
                    size="sm"
                    onClick={() => {
                        setFilters({});
                        document.getElementById('list')?.focus();
                    }}
                >
                    {copy.clearFilters}
                </Button>
            )}
        </div>
    );
}

export function CardList({ notes, states, filters, openNote }: Omit<Props, 'setFilters'>) {
    const { copy, locale } = useLocale();
    const rows = notes.filter((row) => {
        const card = row.card.value;
        if (!card) return false;
        return (
            (!filters.assignee || filters.assignee.id === String(card.assignee.id)) &&
            (!filters.state || filters.state === String(card.state)) &&
            (!filters.tag || row.tags.includes(filters.tag))
        );
    });
    const filtered = filters.assignee || filters.state || filters.tag;
    return (
        <div className="@container min-h-0 flex-1 overflow-y-auto px-7 pb-5 max-md:px-4">
            {rows.length === 0 && (
                <p role="status" className="py-8 text-center text-sub">
                    {filtered ? copy.noMatchingCards : copy.noCards}
                </p>
            )}
            <ul>
                {rows.map((row) => {
                    const { state, assignee, due } = row.card.value!;
                    const column = states.find((s) => s.id === state)!;
                    return (
                        <li key={row.number} className="border-t border-rule">
                            <button
                                type="button"
                                data-row={row.number}
                                className="grid w-full grid-cols-[1fr_auto] items-center gap-2 rounded-button px-1 py-3 text-left text-[14px] wrap-anywhere hover:bg-tint @min-[700px]:grid-cols-[minmax(0,1fr)_18%_21%_110px]"
                                onClick={() => openNote(row.number)}
                            >
                                <span className="col-span-2 flex flex-wrap items-baseline gap-x-3 @min-[700px]:col-span-1">
                                    <span className="text-[16px] font-semibold">
                                        {row.title.trim() || copy.untitled}
                                    </span>
                                    {row.tags.map((tag) => (
                                        <span key={tag} className="text-sub">
                                            #{tag}
                                        </span>
                                    ))}
                                </span>
                                <span className="flex items-center gap-1.5 text-sub [&>svg]:shrink-0">
                                    <CardStateIcon state={column} />
                                    {column[locale]}
                                </span>
                                <span className="flex max-w-40 items-center gap-2">
                                    <Avatar
                                        name={assignee.name}
                                        className="size-6 text-[11px] max-md:size-6 max-md:text-[11px]"
                                    />
                                    <span>
                                        {assignee.name} <AgentBadge writer={assignee} />
                                        {!row.assignee_has_access && ' · ' + copy.noAccess}
                                    </span>
                                </span>
                                {due && (
                                    <time className="text-sub @min-[700px]:text-right" dateTime={due}>
                                        {dueDate(due, locale)}
                                    </time>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
