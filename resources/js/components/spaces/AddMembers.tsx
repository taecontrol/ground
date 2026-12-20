import { useState } from 'react';
import { AgentBadge } from '@/components/notes/Attribution';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { SegmentedChoice } from '@/components/ui/SegmentedChoice';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Grant, ShownSpace, SpaceCandidate } from '@/types';

interface Props {
    space: Pick<ShownSpace, 'people' | 'agents' | 'candidates'>;
    onChange: (member: SpaceCandidate, access: Grant | null) => Promise<boolean>;
}

type Row = SpaceCandidate & { access?: Grant };

export function AddMembers({ space, onChange }: Props) {
    const { copy } = useLocale();
    const [touched, setTouched] = useState(() => new Set<number>());
    const [pending, setPending] = useState<number | null>(null);
    if (!space.candidates) return null;

    const rows: Row[] = [...space.candidates];
    for (const person of space.people) {
        if (touched.has(person.id)) rows.push({ ...person, kind: 'person', access: 'write' });
    }
    for (const agent of space.agents) {
        if (touched.has(agent.id)) rows.push({ ...agent, kind: 'agent' });
    }
    rows.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'person' ? -1 : 1));

    async function change(member: SpaceCandidate, access: Grant | null) {
        setTouched((ids) => new Set(ids).add(member.id));
        setPending(member.id);
        try {
            await onChange(member, access);
        } finally {
            setPending(null);
        }
    }

    if (!rows.length) return <p className="mt-3 text-[15px]">{copy.noCandidates}</p>;
    return (
        <ul className="@container divide-y divide-rule border-y border-rule">
            {rows.map((member) => (
                <Candidate key={member.id} member={member} pending={pending} change={change} />
            ))}
        </ul>
    );
}

function Candidate({
    member,
    pending,
    change,
}: {
    member: Row;
    pending: number | null;
    change: (member: SpaceCandidate, access: Grant | null) => Promise<void>;
}) {
    const { copy } = useLocale();
    const [access, setAccess] = useState<Grant>('read');
    const agent = member.kind === 'agent';
    const choosing = agent && !member.access;
    const action = member.access ? copy.undo : copy.add;
    const levels = { read: copy.readSpace, write: copy.writeSpace };
    const restriction =
        agent && [member.paused && copy.pausedAgent, member.blocked && copy.blockedAgent].filter(Boolean).join(' · ');

    return (
        <li className="grid min-h-[70px] grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-x-2.5 py-3 @max-[15rem]:grid-cols-[38px_minmax(0,1fr)]">
            <div className={cn('col-start-1 row-start-1', choosing && 'self-start @min-[15rem]:row-span-2')}>
                <MemberAvatar member={{ ...member, agent }} />
            </div>
            <div className="col-start-2 row-start-1 min-w-0">
                <div className="text-[15px] leading-snug wrap-anywhere">
                    <strong className="font-semibold">{member.name}</strong>
                    {agent && (
                        <span className="ml-1.5 whitespace-nowrap">
                            <AgentBadge writer={member} />
                        </span>
                    )}
                </div>
                {restriction && <p className="mt-0.5 text-[14px] leading-snug">{restriction}</p>}
                <div className="text-[14px] leading-snug" aria-live="polite">
                    {member.access ? (
                        <p className="mt-0.5">
                            {copy.added} · {levels[member.access]}
                        </p>
                    ) : (
                        !agent && <p className="mt-0.5">{copy.personCanWrite}</p>
                    )}
                </div>
            </div>
            <div className="contents @max-[15rem]:col-span-full @max-[15rem]:mt-2 @max-[15rem]:flex @max-[15rem]:flex-wrap @max-[15rem]:items-center @max-[15rem]:gap-2">
                {choosing && (
                    <div className="col-start-2 row-start-2 @min-[15rem]:mt-1.5">
                        <SegmentedChoice
                            label={fill(copy.accessForMember, { name: member.name })}
                            options={levels}
                            value={access}
                            disabled={pending === member.id}
                            onChange={setAccess}
                        />
                    </div>
                )}
                <Button
                    variant={member.access ? 'link' : 'outline'}
                    className={cn(
                        'col-start-3 row-start-1 justify-self-end px-2.5 @max-[15rem]:ml-auto',
                        choosing && 'row-span-2',
                    )}
                    aria-label={`${action} ${member.name}`}
                    disabled={pending !== null}
                    focusableWhenDisabled
                    pendingAnnouncement={action}
                    onClick={() => change(member, member.access ? null : agent ? access : 'write')}
                >
                    {action}
                </Button>
            </div>
        </li>
    );
}
