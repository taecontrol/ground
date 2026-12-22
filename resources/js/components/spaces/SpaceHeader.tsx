import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { actionSize, pressable } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Bone } from '@/components/ui/Loading';
import { Menu, MenuAction, MenuDivider } from '@/components/ui/Menu';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { stepBack } from '@/lib/overlay';
import type { ListedSpace, ShownSpace, SpacePanel } from '@/types';
import { Access } from './Access';
import { InitialView } from './SpaceTabs';

interface Props {
    space: ShownSpace;
    panel: SpacePanel | null;
    last: boolean;
    onPeople: () => void;
    onSettings: () => void;
    onHistory: () => void;
    onJoin: () => void;
    onLeave: () => void;
    onTrash: () => void;
}

const faces = ['bg-selected text-deep', 'bg-sky text-blue', 'bg-canvas text-ink max-md:hidden'];

export function SpaceHeading({ space, children }: { space?: ListedSpace; children?: ReactNode }) {
    const { copy } = useLocale();

    return (
        <header className="relative z-3 flex-none border-b border-rule px-7 pt-5 pb-[18px] max-md:border-b-0 max-md:px-3 max-md:pt-1 max-md:pb-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:gap-x-1">
                <div className="flex min-h-11 min-w-[min(100%,9rem)] flex-1 items-center gap-3 max-md:gap-1">
                    <IconButton
                        icon="back"
                        label={copy.spaces}
                        className="-ml-2.5 size-11 md:hidden"
                        onClick={() => stepBack('/spaces/mine')}
                    />
                    {space ? (
                        <>
                            <span className="inline-flex items-center border-r border-rule pr-3.5 text-[14px] font-medium text-sub max-md:hidden">
                                <Access visibility={space.visibility} />
                            </span>
                            <span className="mr-1 inline-flex text-sub md:hidden">
                                <Access compact visibility={space.visibility} />
                            </span>
                            <h1 className="min-w-0 flex-1 text-[26px] wrap-anywhere max-md:text-[20px]">
                                {space.name}
                            </h1>
                        </>
                    ) : (
                        <Bone className="h-5 w-48" />
                    )}
                </div>
                {children}
            </div>
            {space?.purpose && (
                <p className="mt-1 max-w-[680px] leading-[1.45] wrap-anywhere max-md:mt-0 max-md:mb-1 max-md:text-[15px]">
                    {space.purpose}
                </p>
            )}
        </header>
    );
}

export function SpaceHeader({ space, panel, last, onPeople, ...menu }: Props) {
    const { copy } = useLocale();
    const count = space.people.length + space.agents.length;
    const label = count === 1 ? copy.oneMember : fill(copy.manyMembers, { n: String(count) });
    const showing = panel === 'people' || panel === 'adding';

    return (
        <SpaceHeading space={space}>
            <div className="ml-auto flex flex-none items-center gap-3 max-md:gap-1">
                <button
                    type="button"
                    data-opens="people"
                    aria-label={label}
                    aria-expanded={showing}
                    className={cn(
                        pressable,
                        actionSize,
                        'flex-none gap-2 px-2 text-[14px] text-sub hover:bg-tint',
                        'aria-expanded:bg-sky aria-expanded:text-deep max-md:gap-1.5 max-md:px-1',
                    )}
                    onClick={onPeople}
                >
                    <span className="isolate flex" aria-hidden="true">
                        {space.people.slice(0, 3).map((person, place) => (
                            <Avatar
                                key={person.id}
                                name={person.name}
                                className={cn(
                                    'size-[28px] border-2 border-surface text-[11px] max-md:size-[28px] max-md:text-[11px]',
                                    place > 0 && '-ml-1.5',
                                    faces[place],
                                )}
                            />
                        ))}
                    </span>
                    <span className="max-md:hidden">{label}</span>
                    <span className="md:hidden">{count}</span>
                </button>
                <SpaceMenu space={space} last={last} {...menu} />
            </div>
        </SpaceHeading>
    );
}

function SpaceMenu({
    space,
    last,
    onSettings,
    onHistory,
    onJoin,
    onLeave,
    onTrash,
}: Omit<Props, 'panel' | 'onPeople'>) {
    const { copy } = useLocale();

    return (
        <Menu id="space-menu" label={copy.spaceMenu} opens="menu" floating="bottom-end">
            {(choose, close) => (
                <>
                    <InitialView space={space} close={close} />
                    <MenuDivider />
                    {(space.on_list || space.can_keep) && (
                        <MenuAction icon="settings" onClick={choose(onSettings)}>
                            {copy.spaceSettings}
                        </MenuAction>
                    )}
                    <MenuAction icon="history" onClick={choose(onHistory)}>
                        {copy.spaceHistory}
                    </MenuAction>
                    {space.trash_count !== null && (
                        <MenuAction icon="trash" onClick={choose(onTrash)}>
                            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                                {copy.trash}
                                {space.trash_count > 0 && (
                                    <span className="text-[14px] font-medium text-sub">{space.trash_count}</span>
                                )}
                            </span>
                        </MenuAction>
                    )}
                    <MenuDivider />
                    {last ? (
                        <p className="px-3 py-2 text-[14px]">{copy.lastMember}</p>
                    ) : space.on_list ? (
                        <MenuAction icon="exit" onClick={choose(onLeave)}>
                            {copy.leaveSpace}
                        </MenuAction>
                    ) : (
                        <MenuAction icon="add" onClick={choose(onJoin)}>
                            {copy.joinSpace}
                        </MenuAction>
                    )}
                </>
            )}
        </Menu>
    );
}
