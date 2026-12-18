import { useState, useRef } from 'react';
import { AgentBadge } from '@/components/notes/Attribution';
import { Avatar, MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { ShownSpace, SpacePerson } from '@/types';

interface Props {
    space: ShownSpace;
    adding: boolean;
    last: boolean;
    community: string;
    onAdding: () => void;
    onAdd: (person: SpacePerson) => Promise<boolean>;
    onRemove: (person: SpacePerson) => Promise<boolean>;
    onRevoke: (id: number) => Promise<boolean>;
    onJoin: () => Promise<void>;
    onLeave: () => void;
}

function byName(one: SpacePerson, other: SpacePerson) {
    return one.name.localeCompare(other.name);
}

export function PeoplePanel({
    space,
    adding,
    last,
    community,
    onAdding,
    onAdd,
    onRemove,
    onRevoke,
    onJoin,
    onLeave,
}: Props) {
    const { copy } = useLocale();
    const add = useRef<HTMLButtonElement>(null);
    const [undone, setUndone] = useState<SpacePerson[]>([]);
    const awaited = adding && space.candidates === null;
    const listed = adding ? (space.candidates ?? []) : space.people;
    const kept = undone.filter((person) => !listed.some((other) => other.id === person.id));
    const rows = [...listed, ...kept].sort(byName);
    const canChange = space.on_list;

    async function toggle(person: SpacePerson, reverts: boolean) {
        const takesOff = adding === reverts;
        const done = await (takesOff ? onRemove(person) : onAdd(person));
        if (done) {
            setUndone((now) =>
                reverts ? now.filter((other) => other.id !== person.id) : [...now, person].sort(byName),
            );
        }
    }

    return (
        <>
            {canChange && !adding && (
                <Button ref={add} variant="link" className="mb-2 -ml-2.5 px-2.5" onClick={onAdding}>
                    <Icon name="addPerson" />
                    {copy.addPeople}
                </Button>
            )}
            {rows.length > 0 && (
                <ul className="divide-y divide-rule border-y border-rule">
                    {rows.map((person) => {
                        const reverts = kept.includes(person);
                        const action = reverts ? copy.undo : adding ? copy.add : copy.remove;

                        return (
                            <li key={person.id} className="flex min-h-[70px] items-center gap-3 py-3">
                                <Avatar
                                    name={person.name}
                                    className={cn('size-9 text-[13px]', reverts && !adding && 'bg-canvas text-sub')}
                                />
                                <div
                                    className={cn(
                                        'min-w-0 flex-1 text-[15px] leading-snug font-semibold wrap-anywhere',
                                        reverts && !adding && 'text-sub',
                                    )}
                                >
                                    {person.name}
                                    {(person.is_you || reverts) && (
                                        <p className="mt-0.5 text-[14px] font-normal">
                                            {reverts ? (adding ? copy.added : copy.removed) : copy.you}
                                        </p>
                                    )}
                                </div>
                                {canChange && !person.is_you && (
                                    <Button
                                        size="sm"
                                        variant={reverts ? 'link' : adding ? 'outline' : 'ghost'}
                                        className={cn(
                                            'px-2.5',
                                            !adding && !reverts && 'hover:bg-blush hover:text-red',
                                            (reverts || !adding) && '-mr-2.5',
                                        )}
                                        aria-label={`${action} ${person.name}`}
                                        pendingAnnouncement={action}
                                        onClick={() => toggle(person, reverts)}
                                    >
                                        {reverts && <Icon name="undo" className="size-4" />}
                                        {action}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {!adding && space.agents.length > 0 && (
                <ul className="divide-y divide-rule border-b border-rule">
                    {space.agents.map((a) => (
                        <li key={a.id} className="flex min-h-[70px] items-center gap-3 py-3">
                            <MemberAvatar member={{ ...a, agent: true }} />
                            <div className="min-w-0 flex-1 text-[15px] leading-snug wrap-anywhere">
                                <strong>{a.name}</strong> <AgentBadge writer={{ kind: 'agent' }} />
                                <p className="mt-0.5 text-[14px]">
                                    {[
                                        fill(copy.ownedBy, { name: a.owner }),
                                        a.access === 'write' ? copy.writeSpace : copy.readSpace,
                                        a.paused && copy.pausedAgent,
                                        a.blocked && copy.blockedAgent,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </p>
                            </div>
                            {canChange && (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="-mr-2.5 px-2.5 hover:bg-blush hover:text-red"
                                    aria-label={copy.remove + ' ' + a.name}
                                    pendingAnnouncement={copy.remove}
                                    onClick={async () => {
                                        await onRevoke(a.id);
                                        requestAnimationFrame(() => {
                                            if (document.activeElement === document.body) add.current?.focus();
                                        });
                                    }}
                                >
                                    {copy.remove}
                                </Button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {rows.length === 0 && (adding || !space.agents.length) && !awaited && (
                <p className="mt-2">{adding ? fill(copy.everyoneHere, { community }) : copy.nobodyHere}</p>
            )}
            {!adding &&
                (last ? (
                    <p className="mt-5 text-[15px]">{copy.lastMember}</p>
                ) : space.on_list ? (
                    <Button variant="ghost" className="mt-3 -ml-3 px-3" onClick={onLeave}>
                        <Icon name="exit" />
                        {copy.leaveSpace}
                    </Button>
                ) : (
                    <Button variant="primary" className="mt-5" pendingAnnouncement={copy.joinSpace} onClick={onJoin}>
                        {copy.joinSpace}
                    </Button>
                ))}
        </>
    );
}
