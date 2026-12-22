import type { ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { useLost } from '@/lib/lostVisit';

const lengths = ['w-[62%]', 'w-[78%]', 'w-[48%]', 'w-[70%]', 'w-[56%]', 'w-[82%]', 'w-[52%]', 'w-[66%]'];
const lines = ['w-full', 'w-[92%]', 'w-[64%]', 'mt-8 w-[38%]', 'w-[88%]', 'w-[95%]', 'w-[71%]', 'w-[83%]'];

export function Bone({ className }: { className?: string }) {
    return <span className={cn('block h-3 rounded-[5px] bg-hover', className)} />;
}

function Rows({
    count,
    className,
    children,
}: {
    count: number;
    className: string;
    children: (length: string) => ReactNode;
}) {
    return Array.from({ length: count }, (_, place) => (
        <div key={place} className={className}>
            {children(lengths[place % lengths.length])}
        </div>
    ));
}

function Text() {
    return (
        <div className="space-y-3.5">
            {lines.map((line) => (
                <Bone key={line} className={line} />
            ))}
        </div>
    );
}

function Inbox() {
    return (
        <div className="flex flex-1 max-[1090px]:block">
            <div className="min-[1090px]:w-[clamp(420px,42%,510px)] min-[1090px]:border-r min-[1090px]:border-rule">
                <div className="h-12 border-b border-rule bg-tint" />
                <div className="p-2.5 max-md:p-2">
                    <Rows
                        count={6}
                        className="flex min-h-[119px] gap-3 border-b border-rule/75 px-3.5 py-5 max-md:px-3"
                    >
                        {(length) => (
                            <>
                                <Bone className="size-[38px] rounded-full" />
                                <div className="flex-1 space-y-3.5 pt-1.5">
                                    <Bone className="h-3.5 w-28" />
                                    <Bone className={cn('h-3.5', length)} />
                                    <Bone className="h-2.5 w-[44%]" />
                                </div>
                            </>
                        )}
                    </Rows>
                </div>
            </div>
            <div className="flex-1 max-[1090px]:hidden">
                <div className="h-16 border-b border-rule" />
                <div className="mx-auto max-w-[826px] px-11 pt-7">
                    <Bone className="mb-9 h-6 w-[58%]" />
                    <Text />
                </div>
            </div>
        </div>
    );
}

function Work() {
    return (
        <div>
            <div className="mb-4 grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 max-[365px]:grid-cols-1 md:hidden">
                <div className="h-11 rounded-button border border-rule" />
                <div className="h-11 rounded-button border border-rule bg-tint" />
            </div>
            {[4, 3].map((count) => (
                <div key={count} className="mb-3">
                    <div className="flex h-9 items-center rounded-small bg-tint px-3">
                        <Bone className="w-32" />
                    </div>
                    <Rows
                        count={count}
                        className="flex h-[83px] flex-col justify-center gap-4 border-b border-rule/65 px-3 md:h-[62px]"
                    >
                        {(length) => (
                            <>
                                <Bone className={cn('h-3.5', length)} />
                                <div className="flex justify-between">
                                    <Bone className="h-2.5 w-28" />
                                    <Bone className="h-2.5 w-16" />
                                </div>
                            </>
                        )}
                    </Rows>
                </div>
            ))}
        </div>
    );
}

function Members() {
    return (
        <div className="flex-1 px-5 max-md:pt-1 md:w-[clamp(285px,40%,454px)] md:flex-none md:border-r md:border-rule md:bg-tint md:pt-5">
            <div className="mb-3 h-11 rounded-button border border-rule" />
            <Rows count={7} className="flex h-16 items-center gap-3">
                {(length) => (
                    <>
                        <Bone className="size-[38px] rounded-full" />
                        <div className="flex-1 space-y-2.5">
                            <Bone className={cn('h-3.5 max-w-44', length)} />
                            <Bone className="h-2.5 w-44" />
                        </div>
                    </>
                )}
            </Rows>
        </div>
    );
}

function Notes() {
    return (
        <div className="px-4 max-md:px-2">
            <Rows
                count={8}
                className="mx-3 flex h-[68px] flex-col justify-center gap-3 border-b border-rule/65 md:h-[50px] md:flex-row md:items-center md:justify-between"
            >
                {(length) => (
                    <>
                        <Bone className={cn('h-3.5 md:max-w-[340px]', length)} />
                        <Bone className="h-2.5 w-32" />
                    </>
                )}
            </Rows>
        </div>
    );
}

function List() {
    return (
        <Rows count={6} className="flex min-h-[78px] items-center gap-3 border-b border-rule/65 px-2">
            {(length) => (
                <>
                    <div className="flex-1 space-y-3">
                        <Bone className={cn('h-3.5 max-w-60', length)} />
                        <Bone className="h-2.5 w-[72%] max-w-80" />
                    </div>
                    <Bone className="h-2.5 w-16" />
                </>
            )}
        </Rows>
    );
}

const shapes = { inbox: Inbox, work: Work, members: Members, notes: Notes, text: Text, list: List };

export function Loading({ shape, className }: { shape: keyof typeof shapes; className?: string }) {
    const { copy } = useLocale();
    const lost = useLost()?.retry !== undefined;
    const Shape = shapes[shape];

    return (
        <div
            data-loading={lost ? 'lost' : ''}
            className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', className)}
        >
            {!lost && (
                <span role="status" className="sr-only">
                    {copy.loading}
                </span>
            )}
            <div
                aria-hidden="true"
                className={cn(
                    'flex flex-1 flex-col [mask-image:linear-gradient(#000_25%,#0000_92%)]',
                    !lost && 'motion-safe:animate-[breathe_1.5s_300ms_ease-in-out_infinite]',
                )}
            >
                <Shape />
            </div>
        </div>
    );
}
