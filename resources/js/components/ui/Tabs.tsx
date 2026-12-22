import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { pressable, segmentSize } from './Button';
import { Icon, type IconName } from './Icon';

interface Props<Id extends string> {
    label: string;
    segmented?: boolean;
    action?: ReactNode;
    pinned?: { id: Id; label: string };
    tabs: { id: Id; label: string; icon?: IconName }[];
    selected: Id;
    controls: string;
    onSelect: (id: Id) => void;
}

export function Tabs<Id extends string>({
    label,
    tabs,
    selected,
    controls,
    onSelect,
    segmented,
    action,
    pinned,
}: Props<Id>) {
    function choose(id: Id) {
        onSelect(id);
        document.getElementById(id)?.focus();
    }

    function move(event: KeyboardEvent, index: number) {
        const last = tabs.length - 1;
        const next = {
            ArrowLeft: index === 0 ? last : index - 1,
            ArrowRight: index === last ? 0 : index + 1,
            Home: 0,
            End: last,
        }[event.key];
        if (next !== undefined) {
            event.preventDefault();
            choose(tabs[next].id);
        }
    }

    const active = tabs.findIndex((tab) => tab.id === selected);
    return (
        <div
            className={
                segmented
                    ? 'flex gap-1 rounded-button bg-tint p-0.5 max-md:gap-0 @max-[30rem]:gap-0 touch-target:my-[5px]'
                    : 'flex gap-[30px] border-b border-rule max-md:justify-between max-md:gap-0'
            }
        >
            <div role="tablist" aria-label={label} className="contents">
                {tabs.map((tab, index) => (
                    <button
                        key={tab.id}
                        type="button"
                        id={tab.id}
                        role="tab"
                        aria-controls={controls}
                        aria-description={pinned?.id === tab.id ? pinned.label : undefined}
                        tabIndex={selected === tab.id ? 0 : -1}
                        aria-selected={selected === tab.id}
                        className={cn(
                            pressable,
                            segmented
                                ? [
                                      segmentSize,
                                      'gap-[5px] rounded-small px-2.5 text-[14px] font-medium text-sub hover:text-blue aria-selected:bg-surface aria-selected:font-semibold aria-selected:text-blue aria-selected:shadow-sm max-md:px-[9px] @max-[30rem]:px-[8px]',
                                      action && index > active && 'order-last',
                                      action && '@max-[22rem]:px-1',
                                      action &&
                                          index === active &&
                                          '-mr-1 rounded-r-none max-md:mr-0 @max-[30rem]:mr-0',
                                  ]
                                : [
                                      'relative h-[46px] rounded-none text-[15px] font-medium text-sub hover:text-blue',
                                      'max-md:text-[14px] max-[375px]:text-[13px]',
                                      'aria-selected:font-bold aria-selected:text-blue',
                                      "aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:-bottom-px aria-selected:after:content-['']",
                                      'aria-selected:after:h-[3px] aria-selected:after:rounded-small aria-selected:after:bg-current',
                                  ],
                        )}
                        onClick={() => choose(tab.id)}
                        onKeyDown={(event) => move(event, index)}
                    >
                        {pinned?.id === tab.id ? (
                            <Icon name="pin" className="size-4 fill-current text-blue" />
                        ) : (
                            tab.icon && <Icon name={tab.icon} className="size-4 max-md:hidden @max-[30rem]:hidden" />
                        )}
                        {tab.label}
                    </button>
                ))}
            </div>
            {action}
        </div>
    );
}
