import { AgentBadge } from '@/components/notes/Attribution';
import { columnCategories } from '@/components/notes/cards';
import { Avatar } from '@/components/ui/Avatar';
import { fill, useLocale } from '@/i18n/locale';
import { day } from '@/lib/dates';
import type { CardState, HistoryLine, Locale } from '@/types';
import type { Copy } from '@/i18n/en';

function told(line: HistoryLine, copy: Copy, community: string, locale: Locale, stateName: (id: number) => string) {
    if (line.kind === 'columns_reordered') return fill(copy.reordered, { order: line.to.map(stateName).join(' → ') });
    if (line.kind === 'state_deleted') {
        const from = line.from[locale];
        return line.to
            ? fill(copy.deletedStateMoved, { from, to: line.to[locale] })
            : fill(copy.deletedState, { from });
    }
    if (line.kind === 'state_added' || line.kind === 'state_edited') {
        const label = (state: CardState) =>
            fill(copy.stateWithCategory, { name: state[locale], category: columnCategories(copy)[state.category] });
        return line.from
            ? fill(copy.editedState, { from: label(line.from), to: label(line.to) })
            : fill(copy.addedState, { to: label(line.to) });
    }
    const values = { community, name: line.subject ?? '', from: line.from ?? '', to: line.to ?? '' };

    switch (line.kind) {
        case 'agent_departed':
            return copy.historyAccessLost;
        case 'agent_access': {
            const text =
                line.to === 'read'
                    ? line.from === 'write'
                        ? copy.historyLimited
                        : copy.historyRead
                    : line.to === 'write'
                      ? copy.historyWrite
                      : copy.historyRemoved;
            const [before, after] = text.split('{name}');
            return (
                <>
                    {before}
                    {line.subject} <AgentBadge writer={{ kind: 'agent' }} />
                    {after}
                </>
            );
        }
        case 'created':
            return copy.historyCreated;
        case 'renamed':
            return fill(copy.historyRenamed, values);
        case 'purpose_changed':
            return line.to ? fill(copy.historyPurpose, values) : copy.historyPurposeCleared;
        case 'opened':
            return fill(copy.historyOpened, values);
        case 'closed':
            return copy.historyClosed;
        case 'joined':
            return copy.historyJoined;
        case 'added':
            return fill(copy.historyAdded, values);
        case 'removed':
            return fill(copy.historyRemoved, values);
        case 'left':
            return copy.historyLeft;
        case 'claimed':
            return copy.historyClaimed;
        case 'deleted':
            return copy.historyDeleted;
        case 'restored':
            return copy.historyRestored;
        case 'departed':
            return fill(copy.historyDeparted, values);
        case 'guide_set':
            return fill(copy.historyGuideSet, values);
        case 'guide_cleared':
            return fill(copy.historyGuideCleared, values);
        case 'note_trashed':
            return fill(copy.historyNoteTrashed, values);
        case 'note_restored':
            return fill(copy.historyNoteRestored, values);
        case 'note_purged':
            return fill(copy.historyNotePurged, values);
    }
}

export function HistoryList({
    lines,
    community,
    states,
}: {
    lines: HistoryLine[];
    community: string;
    states: CardState[];
}) {
    const { copy, locale } = useLocale();

    const names = new Map(states.map((state) => [state.id, state[locale]]));
    for (const line of lines) {
        if (line.kind === 'state_deleted') names.set(line.from.id, line.from[locale]);
    }

    return (
        <ol>
            {lines.map((line, place) => {
                const who =
                    (line.kind === 'departed' || line.kind === 'agent_departed' ? line.subject : line.actor) ?? '';

                return (
                    <li
                        key={lines.length - place}
                        className="flex items-start gap-3 border-b border-rule py-4 last:border-none"
                    >
                        <Avatar name={who} className="size-9 text-[13px]" />
                        <div className="min-w-0 flex-1 text-[15px] leading-[1.45] wrap-anywhere">
                            <strong className="font-semibold">{who}</strong>{' '}
                            {(line.kind === 'agent_departed' || line.actor_kind === 'agent') && (
                                <>
                                    <AgentBadge writer={{ kind: 'agent' }} />{' '}
                                </>
                            )}
                            {told(line, copy, community, locale, (id) => names.get(id) ?? String(id))}
                            <div className="mt-1 text-[13px] text-sub">{day(line.at, locale)}</div>
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
