import type { ReactNode } from 'react';

export function RowText({ title, children }: { title: ReactNode; children?: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <strong className="text-[17px] font-semibold tracking-[-0.012em] max-md:text-[16px]">{title}</strong>
            {children}
        </span>
    );
}
