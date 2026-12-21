import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

function revealChoice(list: HTMLElement) {
    list.querySelector('label:has(:checked)')?.scrollIntoView({ block: 'nearest' });
}

function watchChoices(list: HTMLDivElement | null) {
    if (!list) return;
    const update = () => {
        const { scrollTop, scrollHeight, clientHeight } = list;
        list.toggleAttribute('data-above', scrollTop > 1);
        list.toggleAttribute('data-below', scrollHeight - clientHeight - scrollTop > 1);
    };

    if (list.scrollHeight > list.clientHeight) revealChoice(list);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(list);
    observer.observe(list.firstElementChild!);
    list.addEventListener('scroll', update);
    return () => {
        observer.disconnect();
        list.removeEventListener('scroll', update);
    };
}

export function OutsideChoiceList({ children }: { children: ReactNode }) {
    return (
        <div
            ref={watchChoices}
            onChange={(event) => revealChoice(event.currentTarget)}
            className={cn(
                'max-h-[242px] scroll-py-7 [scrollbar-width:thin] [scrollbar-color:var(--color-sky)_transparent] overflow-y-auto',
                'data-above:mask-t-from-[calc(100%-1rem)] data-below:mask-b-from-[calc(100%-1rem)] forced-colors:mask-none',
            )}
        >
            <div className="grid gap-2 p-1">{children}</div>
        </div>
    );
}

export function OutsideChoice({
    name,
    checked,
    select,
    compact,
    children,
}: {
    name: string;
    checked: boolean;
    select: () => void;
    compact?: boolean;
    children: ReactNode;
}) {
    return (
        <label
            className={cn(
                'flex min-h-14 cursor-pointer items-center gap-3 rounded-field border-2 border-transparent bg-field px-4 py-3 text-left text-[18px] font-semibold hover:bg-night has-checked:border-white has-checked:bg-night has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus max-md:px-3 max-md:text-[17px]',
                compact && 'min-h-[52px] justify-center gap-2 px-2 text-[16px] max-md:px-2 max-md:text-[15px]',
            )}
        >
            <input
                type="radio"
                className="size-5 min-h-0 min-w-0 shrink-0 appearance-none rounded-full border-2 border-sky outline-none checked:border-white checked:bg-white checked:shadow-[inset_0_0_0_4px_var(--color-night)] forced-colors:appearance-auto"
                name={name}
                checked={checked}
                onChange={select}
            />
            {children}
        </label>
    );
}
