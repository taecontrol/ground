import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';

const widths = {
    text: 'w-[min(100%,552px)]',
    list: 'w-[min(100%,684px)]',
};

interface PageProps {
    width?: keyof typeof widths;
    className?: string;
    children: ReactNode;
}

export function Page({ width = 'text', className, children }: PageProps) {
    return <section className={cn('flex-none', widths[width], className)}>{children}</section>;
}

export function PageHeader({ title, backLabel }: { title: string; backLabel: string }) {
    return (
        <div className="flex items-center gap-4 max-md:gap-3.5">
            <IconButton
                href="/"
                icon="back"
                label={backLabel}
                variant="outline"
                className="size-10 rounded-button"
                iconClassName="mt-0.5 text-sub"
            />
            <h1 className="outline-none max-md:text-[24px]">{title}</h1>
        </div>
    );
}

export interface Fact {
    icon: IconName;
    term: string;
    detail: ReactNode;
}

export function Facts({ facts }: { facts: Fact[] }) {
    return (
        <dl className="mt-[25px]">
            {facts.map((fact) => (
                <div
                    key={fact.term}
                    className="grid grid-cols-[20px_1fr] gap-x-3 gap-y-[5px] border-t border-rule py-5"
                >
                    <Icon name={fact.icon} className="mt-0.5 text-sub" />
                    <dt className="text-[15px] font-bold">{fact.term}</dt>
                    <dd className="col-start-2 text-pretty wrap-anywhere text-sub max-md:text-[17px] max-md:tracking-[0.01em]">
                        {fact.detail}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

interface SectionProps {
    id: string;
    icon: IconName;
    title: string;
    className?: string;
    children: ReactNode;
}

export function Section({ id, icon, title, className, children }: SectionProps) {
    return (
        <section className={cn('border-t border-rule pt-5', className)} aria-labelledby={id}>
            <h2
                id={id}
                className="grid grid-cols-[20px_minmax(0,1fr)] items-center gap-3 text-[15px] font-bold wrap-anywhere"
            >
                <Icon name={icon} className="text-sub" />
                {title}
            </h2>
            {children}
        </section>
    );
}
