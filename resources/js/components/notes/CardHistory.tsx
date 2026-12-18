import { fill, useLocale } from '@/i18n/locale';
import { clock, day } from '@/lib/dates';
import type { CardRevision, CardState, Locale } from '@/types';
import { clientName, AgentBadge } from './Attribution';

export function dueDate(date: string, locale: Locale) {
    return day(date + 'T12:00:00', locale);
}

export function CardHistory({ states, changes }: { states: CardState[]; changes: CardRevision[] }) {
    const { copy, locale } = useLocale();
    const state = (id: number) => states.find((s) => s.id === id)![locale];
    function action(index: number) {
        const before = changes[index - 1]?.value;
        const after = changes[index].value;
        if (!after) return copy.cardRemoved;
        if (!before)
            return (
                <>
                    {[copy.cardCreated, state(after.state), after.assignee.name].join(' · ')}{' '}
                    <AgentBadge writer={after.assignee} />
                    {after.due && ' · ' + dueDate(after.due, locale)}
                    {after.external_reference && ' · ' + after.external_reference}
                </>
            );
        if (before.state !== after.state)
            return fill(copy.cardMoved, { from: state(before.state), to: state(after.state) });
        if (before.assignee.id !== after.assignee.id)
            return (
                <>
                    {fill(copy.cardAssigned, { name: after.assignee.name })} <AgentBadge writer={after.assignee} />
                </>
            );
        if (before.external_reference !== after.external_reference)
            return after.external_reference
                ? fill(copy.referenceSet, { reference: after.external_reference })
                : copy.referenceCleared;
        return after.due ? fill(copy.cardDated, { date: dueDate(after.due, locale) }) : copy.dateCleared;
    }
    return (
        <ol className="mx-auto w-full max-w-[760px] px-6 py-5">
            {changes
                .map(({ version, by, at }, index) => (
                    <li key={version} className="flex gap-4 border-b border-rule py-4">
                        <time className="text-[14px] text-sub" dateTime={at}>
                            {clock(at)}
                        </time>
                        <div className="min-w-0 wrap-anywhere">
                            <strong className="font-semibold">{action(index)}</strong>
                            <p className="mt-1 text-[14px] text-sub">
                                {by.name} <AgentBadge writer={by} /> · {clientName(by, copy)} · {day(at, locale)}
                            </p>
                        </div>
                    </li>
                ))
                .reverse()}
        </ol>
    );
}
