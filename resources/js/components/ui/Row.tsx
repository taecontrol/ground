import type { ReactNode } from 'react';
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
