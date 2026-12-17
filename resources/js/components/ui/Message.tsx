import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';

interface Props {
    children: ReactNode;
    problem?: boolean;
    id?: string;
    className?: string;
}

export function Message({ children, problem = false, id, className }: Props) {
    const fresh = useRef(true);
    const message = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fresh.current = false;
    }, []);

    useEffect(() => {
        const node = message.current;
        if (problem && node?.closest('[data-scene]')) node.scrollIntoView({ block: 'nearest' });
    }, [problem, children]);

    return (
        <div
            ref={message}
            id={id}
            data-slot="message"
            className={cn(
                'flex items-start gap-[9px] rounded-field bg-field px-4 py-3.5 text-left text-[16px] leading-[1.45]',
                'max-md:p-3 max-md:leading-[1.5] max-md:tracking-[0.01em]',
                problem && 'bg-blush text-red',
                problem && 'scroll-m-3',
                problem && fresh.current && 'motion-safe:animate-[open_200ms_both]',
                className,
            )}
            role={problem ? 'alert' : undefined}
        >
            <Icon name={problem ? 'error' : 'info'} className="mt-0.5" />
            <span className="min-w-0 text-pretty wrap-anywhere">{children}</span>
        </div>
    );
}

export function Callout({ children, className }: { children: string; className?: string }) {
    return (
        <p
            className={cn(
                'flex gap-2.5 rounded-field bg-tint px-3.5 py-3 text-[15px] leading-[1.45] text-ink',
                className,
            )}
        >
            <Icon name="info" className="mt-0.5 size-[18px] text-sub" />
            {children}
        </p>
    );
}
