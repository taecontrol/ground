import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';

export function RowText({ title, children }: { title: ReactNode; children?: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <strong className="text-[17px] font-semibold tracking-[-0.012em] max-md:text-[16px]">{title}</strong>
            {children}
        </span>
    );
}

interface ActionRowProps {
    icon: IconName;
    title: string;
    children: ReactNode;
    opensDialog?: boolean;
    onClick: () => void;
}

export function ActionRow({ icon, title, children, opensDialog, onClick }: ActionRowProps) {
    return (
        <button
            type="button"
            aria-haspopup={opensDialog ? 'dialog' : undefined}
            className={cn(
                'mt-6 flex min-h-14 w-full items-center gap-3 rounded-field px-4 py-3 text-left',
                opensDialog ? 'bg-tint hover:bg-hover' : 'border border-rule hover:bg-tint',
            )}
            onClick={onClick}
        >
            <Icon name={icon} className="size-5 text-blue" />
            <span className="min-w-0 flex-1">
                <span className="block font-semibold">{title}</span>
                <span className="block text-[14px] text-sub">{children}</span>
            </span>
            <Icon name="next" className="size-4 text-sub" />
        </button>
    );
}

export function GridRow({ children, className, ...props }: ComponentPropsWithoutRef<'button'>) {
    return (
        <li className="border-b border-rule">
            <button
                type="button"
                {...props}
                className={cn(
                    className,
                    'relative w-full py-2 text-left text-[14px] leading-[1.3] hover:bg-tint focus-visible:-outline-offset-2 @min-[720px]:min-h-14',
                    '@max-[720px]:grid-cols-2 @max-[720px]:items-start @max-[720px]:gap-x-3 @max-[720px]:gap-y-1.5 @max-[720px]:px-3 @max-[720px]:py-2.5',
                )}
            >
                {children}
                <Icon
                    name="next"
                    className="size-3.5 text-sub @max-[720px]:absolute @max-[720px]:top-3.5 @max-[720px]:right-3"
                />
            </button>
        </li>
    );
}

export function ChoiceRow({ children, ...props }: ComponentPropsWithoutRef<'input'>) {
    return (
        <label className="relative flex cursor-pointer">
            <input {...props} type="radio" className="peer absolute inset-0 z-1 size-full cursor-pointer opacity-0" />
            <span className="flex min-h-12 w-full items-center gap-2 rounded-button px-2.5 py-2 text-[16px] font-medium inset-ring-1 inset-ring-edge peer-checked:bg-sky peer-checked:text-deep peer-checked:inset-ring-2 peer-checked:inset-ring-blue peer-hover:bg-tint peer-checked:peer-hover:bg-sky peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-4 peer-focus-visible:outline-focus">
                {children}
                <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
                    {props.checked ? (
                        <Icon name="check" className="size-5 text-blue" />
                    ) : (
                        <span className="size-4 rounded-full border-[1.5px] border-sub" />
                    )}
                </span>
            </span>
        </label>
    );
}
