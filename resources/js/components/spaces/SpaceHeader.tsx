import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { pressable } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { ShownSpace, SpacePanel } from '@/types';
import { Access } from './Access';

interface Props {
    space: ShownSpace;
    panel: SpacePanel | null;
    last: boolean;
    onPeople: () => void;
    onSettings: () => void;
    onHistory: () => void;
    onJoin: () => void;
    onLeave: () => void;
}

const faces = ['bg-selected text-deep', 'bg-sky text-blue', 'bg-canvas text-ink max-md:hidden'];

export function SpaceHeader({ space, panel, last, onPeople, ...menu }: Props) {
    const { copy } = useLocale();
    const count = space.people.length;
    const label = count === 1 ? copy.onePerson : fill(copy.manyPeople, { n: String(count) });
    const showing = panel === 'people' || panel === 'adding';

    return (
        <header className="relative z-1 flex-none border-b border-rule px-7 pt-5 pb-[18px] max-md:px-4 max-md:py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-md:gap-x-1">
                <div className="flex min-w-[min(100%,9rem)] flex-1 items-center gap-3 max-md:gap-1">
                    <span className="inline-flex items-center border-r border-rule pr-3.5 text-[14px] font-medium text-sub max-md:hidden">
                        <Access visibility={space.visibility} />
                    </span>
                    <span className="mr-1 inline-flex text-sub md:hidden">
                        <Access compact visibility={space.visibility} />
                    </span>
                    <h1 className="min-w-0 flex-1 text-[26px] wrap-anywhere max-md:text-[21px]">{space.name}</h1>
                </div>
                <div className="ml-auto flex flex-none items-center gap-3 max-md:gap-1">
                    <button
                        type="button"
                        data-opens="people"
                        aria-label={label}
                        aria-expanded={showing}
                        className={cn(
                            pressable,
                            'min-h-11 flex-none gap-2 px-2 text-[14px] text-sub hover:bg-tint',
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
                                        'size-[33px] border-2 border-white text-[12px] max-md:size-7 max-md:text-[11px]',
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
            </div>
            {space.purpose && (
                <p className="mt-1 max-w-[680px] leading-[1.45] wrap-anywhere max-md:mt-1.5 max-md:text-[15px]">
                    {space.purpose}
                </p>
            )}
        </header>
    );
}

function MenuAction({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            role="menuitem"
            className={cn(
                pressable,
                'w-full justify-start gap-[11px] p-[11px] text-left text-[15px] font-medium hover:bg-hover',
            )}
            onClick={onClick}
        >
            <Icon name={icon} className="text-sub" />
            {children}
        </button>
    );
}

function SpaceMenu({ space, last, onSettings, onHistory, onJoin, onLeave }: Omit<Props, 'panel' | 'onPeople'>) {
    const { copy } = useLocale();
    const [open, setOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) {
            return;
        }
        const closeOutside = (event: Event) => {
            if (!menu.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('click', closeOutside);
        document.addEventListener('focusin', closeOutside);
        return () => {
            document.removeEventListener('click', closeOutside);
            document.removeEventListener('focusin', closeOutside);
        };
    }, [open]);

    function choose(action: () => void) {
        return () => {
            setOpen(false);
            trigger.current?.focus({ preventScroll: true });
            action();
        };
    }

    function step(by: number) {
        const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? (by > 0 ? 0 : items.length - 1) : (at + by + items.length) % items.length;
        items[next]?.focus();
    }

    return (
        <div
            ref={menu}
            className="relative flex-none"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && open) {
                    event.stopPropagation();
                    setOpen(false);
                    trigger.current?.focus({ preventScroll: true });
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    setOpen(true);
                    const by = event.key === 'ArrowDown' ? 1 : -1;
                    window.requestAnimationFrame(() => step(by));
                }
            }}
        >
            <button
                ref={trigger}
                type="button"
                data-opens="menu"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls="space-menu"
                aria-label={copy.spaceMenu}
                className={cn(
                    pressable,
                    'size-10 text-sub hover:bg-tint aria-expanded:bg-sky aria-expanded:text-blue max-md:size-11',
                )}
                onClick={() => setOpen(!open)}
            >
                <Icon name="more" className="size-6" />
            </button>
            <div
                id="space-menu"
                role="menu"
                aria-label={copy.spaceMenu}
                hidden={!open}
                className={cn(
                    'absolute top-full right-0 z-2 mt-1 w-[252px] rounded-[19px] border border-edge bg-white p-1.5',
                    'shadow-[0_8px_26px_#152a501c,0_2px_4px_#182b4710]',
                    open && 'motion-safe:animate-[open_150ms_both]',
                )}
            >
                {(space.on_list || space.can_keep) && (
                    <MenuAction icon="settings" onClick={choose(onSettings)}>
                        {copy.spaceSettings}
                    </MenuAction>
                )}
                <MenuAction icon="history" onClick={choose(onHistory)}>
                    {copy.spaceHistory}
                </MenuAction>
                <div className="mx-2 my-1 border-t border-rule" />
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
            </div>
        </div>
    );
}
