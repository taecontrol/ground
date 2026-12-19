import { Link } from '@inertiajs/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { day } from '@/lib/dates';
import type { NoteMover, TrashedNote } from '@/types';
import { AgentBadge } from './Attribution';

export interface Purging {
    number: number;
    title: string;
}

export function TrashList({
    entries,
    onRestore,
    onPurge,
}: {
    entries: TrashedNote[];
    onRestore: (number: number) => void;
    onPurge: (entry: Purging) => void;
}) {
    const { copy, locale } = useLocale();

    if (entries.length === 0) {
        return (
            <div className="flex flex-col items-center px-2 pt-10 pb-6 text-center">
                <span className="grid size-[62px] place-items-center rounded-full bg-tint text-sub">
                    <Icon name="trash" className="size-[27px]" />
                </span>
                <h3 className="mt-4 text-[19px] font-bold tracking-[-0.02em]">{copy.trashEmpty}</h3>
            </div>
        );
    }

    return (
        <>
            <p className="text-[14px] text-sub">{copy.trashNote}</p>
            <ol className="mt-3 border-t border-rule">
                {entries.map((entry) => {
                    const n = String(entry.number);

                    return (
                        <li key={entry.number} className="border-b border-rule py-4 last:border-none">
                            <Link
                                href={`/notes/${n}`}
                                preserveState
                                preserveScroll
                                className="group -mx-1 block rounded-small px-1 outline-offset-2 hover:text-blue"
                            >
                                <span className="text-[16px] leading-[1.35] font-semibold tracking-[-0.012em] wrap-anywhere group-hover:underline group-hover:decoration-rule group-hover:underline-offset-4">
                                    <code className="mr-2 font-mono text-[13px] font-medium text-sub">{n}</code>
                                    {entry.title || copy.untitled}
                                </span>
                            </Link>
                            <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[14px] leading-[1.45] text-sub">
                                <span className="min-w-0 wrap-anywhere">
                                    {fill(copy.trashedBy, { name: entry.by.name })}
                                </span>
                                <AgentBadge writer={entry.by} />
                                <span aria-hidden="true">·</span>
                                <span>{day(entry.at, locale)}</span>
                            </p>
                            <div className="mt-3 flex flex-wrap gap-1">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    aria-label={fill(copy.restoreNote, { n })}
                                    pendingAnnouncement={copy.restore}
                                    onClick={() => onRestore(entry.number)}
                                >
                                    <Icon name="undo" />
                                    {copy.restore}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    data-purge={entry.number}
                                    className="text-red hover:bg-blush"
                                    aria-label={fill(copy.purgeNote, { n })}
                                    onClick={() => onPurge({ number: entry.number, title: entry.title })}
                                >
                                    {copy.deleteForever}
                                </Button>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </>
    );
}

export function MovedNotice({ number, onUndo }: { number: number; onUndo: () => void }) {
    const { copy } = useLocale();
    const undo = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        let frame = 0;
        let tries = 0;
        const land = () => {
            const button = undo.current;
            button?.focus({ preventScroll: true });
            if (button && document.activeElement !== button && tries++ < 30) {
                frame = window.requestAnimationFrame(land);
            }
        };
        land();
        return () => window.cancelAnimationFrame(frame);
    }, [number]);

    return (
        <div
            role="status"
            className="flex min-h-12 items-center gap-2.5 rounded-field bg-sky py-1 pr-1 pl-4 text-[15px] text-deep motion-safe:animate-[open_200ms_both]"
        >
            <Icon name="trash" className="size-[18px] flex-none text-blue" />
            <span className="min-w-0 flex-1">{fill(copy.movedToTrash, { n: String(number) })}</span>
            <Button
                ref={undo}
                variant="ghost"
                size="sm"
                className="flex-none text-blue hover:bg-selected"
                pendingAnnouncement={copy.undo}
                onClick={onUndo}
            >
                <Icon name="undo" />
                {copy.undo}
            </Button>
        </div>
    );
}

export function TrashedBand({
    number,
    mover,
    at,
    onRestore,
    onPurge,
}: {
    number: number;
    mover: NoteMover;
    at: string;
    onRestore: () => void;
    onPurge: () => void;
}) {
    const { copy, locale } = useLocale();
    const n = String(number);
    const [before, after] = fill(copy.trashedOn, { date: day(at, locale) }).split('{name}');

    return (
        <div className="w-full px-1 pt-1 pb-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-field bg-tint px-4 py-3">
                <Icon name="trash" className="size-5 flex-none text-sub max-[520px]:hidden" />
                <p className="min-w-[min(100%,240px)] flex-1 text-[15px] leading-[1.45] wrap-anywhere text-ink">
                    {before}
                    {mover.name}
                    {mover.kind === 'agent' && (
                        <>
                            {' '}
                            <AgentBadge writer={mover} />
                        </>
                    )}
                    {after}
                </p>
                <div className="flex max-w-full flex-wrap gap-1.5">
                    <Button
                        variant="primary"
                        size="sm"
                        aria-label={fill(copy.restoreNote, { n })}
                        pendingAnnouncement={copy.restore}
                        onClick={onRestore}
                    >
                        <Icon name="undo" />
                        {copy.restore}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-red hover:bg-blush"
                        aria-label={fill(copy.purgeNote, { n })}
                        onClick={onPurge}
                    >
                        {copy.deleteForever}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export function InTrashMark({ className }: { className?: string }) {
    const { copy } = useLocale();

    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-small bg-tint px-2 py-1 text-[13px] font-semibold text-sub',
                className,
            )}
        >
            <Icon name="trash" className="size-4" />
            {copy.inTrash}
        </span>
    );
}

export function PurgeDialog({
    entry,
    alert,
    onPurge,
    onCancel,
}: {
    entry: Purging;
    alert: ReactNode;
    onPurge: () => void;
    onCancel: () => void;
}) {
    const { copy } = useLocale();

    return (
        <Dialog title={copy.purgeTitle} align="start" width="form" onClose={onCancel}>
            {alert}
            <p className="mt-4 text-[17px] leading-[1.32] font-semibold tracking-[-0.012em] wrap-anywhere">
                <code className="mr-2 font-mono text-[14px] font-medium text-sub">{entry.number}</code>
                {entry.title || copy.untitled}
            </p>
            <p className="mt-2 leading-[1.45] text-ink">{fill(copy.purgeNoteEffect, { n: String(entry.number) })}</p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={onCancel}>
                    {copy.cancel}
                </Button>
                <Button variant="danger" pendingAnnouncement={copy.deleteForever} onClick={onPurge}>
                    {copy.deleteForever}
                </Button>
            </div>
        </Dialog>
    );
}
