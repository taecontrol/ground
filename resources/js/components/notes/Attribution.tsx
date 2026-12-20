import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import type { Copy } from '@/i18n/en';
import { cn } from '@/lib/cn';
import { clock, day } from '@/lib/dates';
import type { Locale, NoteWriter } from '@/types';

export const clientName = (writer: NoteWriter, copy: Copy) =>
    writer.kind === 'agent' ? writer.client : copy.webClient;

export const fullTime = (at: string, locale: Locale) => `${day(at, locale)} · ${clock(at)}`;

const shortSameYear: Record<Locale, Intl.DateTimeFormat> = {
    en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }),
    es: new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' }),
};

const shortWithYear: Record<Locale, Intl.DateTimeFormat> = {
    en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    es: new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' }),
};

export function shortTime(at: string, locale: Locale): string {
    const date = new Date(at);
    const now = new Date();
    if (
        date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate()
    ) {
        return clock(at);
    }

    return (date.getFullYear() === now.getFullYear() ? shortSameYear : shortWithYear)[locale].format(date);
}

export function AgentBadge({ writer }: { writer: Pick<NoteWriter, 'kind'> }) {
    const { copy } = useLocale();
    if (writer.kind !== 'agent') {
        return null;
    }

    return (
        <span className="shrink-0 rounded-small bg-sky px-1.5 py-0.5 text-[12px] leading-[1.25] font-semibold text-deep">
            {copy.agentBadge}
        </span>
    );
}

export function GuideMark() {
    const { copy } = useLocale();

    return (
        <span className="inline-flex flex-none items-center gap-1 text-[13px] font-semibold text-blue">
            <Icon name="guide" className="size-4" />
            {copy.guide}
        </span>
    );
}

export function Byline({ origin }: { origin: NoteWriter }) {
    const { copy } = useLocale();

    return (
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[14px] text-sub">
            <span className="min-w-0 wrap-anywhere">{fill(copy.byWriter, { name: origin.name })}</span>
            <AgentBadge writer={origin} />
        </span>
    );
}

interface EditLineProps {
    by: NoteWriter;
    at: string;
    edited: boolean;
    fresh?: boolean;
}

export function EditLine({ by, at, edited, fresh = false }: EditLineProps) {
    const { copy, locale } = useLocale();

    return (
        <div
            className={cn(
                'flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[14px] leading-snug text-sub',
                fresh && 'font-medium text-blue',
            )}
        >
            {fresh && <Icon name="history" className="size-4 flex-none" />}
            <span className="wrap-anywhere">{edited ? fill(copy.editedBy, { name: by.name }) : copy.noteCreated}</span>
            {edited && <AgentBadge writer={by} />}
            <span aria-hidden="true">·</span>
            <span className="min-w-0 wrap-anywhere">{clientName(by, copy)}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={at}>{fullTime(at, locale)}</time>
        </div>
    );
}
