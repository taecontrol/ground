import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { pressable } from './Button';
import { Icon } from './Icon';

const row = cn(
    'relative flex min-h-[78px] w-full min-w-0 items-center justify-start gap-[15px] px-2.5 py-[17px]',
    'text-left leading-[1.4] wrap-anywhere max-md:gap-[11px] max-md:px-[7px] max-md:py-4',
);

interface Props {
    opens?: () => void;
    arrowClassName?: string;
    children: ReactNode;
}

export function Row({ opens, arrowClassName, children }: Props) {
    if (!opens) {
        return <div className={row}>{children}</div>;
    }

    return (
        <button
            type="button"
            className={cn(
                pressable,
                row,
                'group rounded-none hover:bg-tint focus-visible:bg-tint focus-visible:-outline-offset-3',
                'active:bg-sky active:-outline-offset-3 active:filter-none hover:active:bg-tint',
                'max-md:min-h-11 max-md:min-w-11',
            )}
            aria-haspopup="dialog"
            onClick={opens}
        >
            {children}
            <Icon name="next" className={cn('size-[17px] text-sub group-hover:text-blue', arrowClassName)} />
        </button>
    );
}

export function RowText({ title, children }: { title: ReactNode; children?: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <strong className="text-[17px] font-semibold tracking-[-0.012em] max-md:text-[16px]">{title}</strong>
            {children}
        </span>
    );
}

export const rowDetail = 'text-[15px] font-normal tracking-normal text-sub max-md:text-[14px]';
