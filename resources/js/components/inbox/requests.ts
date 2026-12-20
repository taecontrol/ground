import { router } from '@inertiajs/react';
import { send } from '@/lib/api';
import type { Locale, PersonalRequest } from '@/types';

export type Action = 'save' | 'clear' | 'return' | { until: string };
export type Failure = {
    message: 'requestChanged' | 'clearFailed' | 'unconfirmed' | 'dateFailed' | 'saveLaterFailed' | 'returnFailed';
    date?: string;
};

export function returnDate(choice: string, today: string) {
    if (choice !== 'tomorrow' && choice !== 'week') return choice;
    const days = choice === 'tomorrow' ? 1 : 7;
    return new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
}

const utcDateFormats = new Map<string, Intl.DateTimeFormat>();

function utcDateFormat(locale: Locale, full: boolean, sameYear: boolean): Intl.DateTimeFormat {
    const key = `${locale}:${Number(full)}:${Number(sameYear)}`;
    let format = utcDateFormats.get(key);
    if (!format) {
        format = new Intl.DateTimeFormat(locale === 'es' ? 'es' : 'en-GB', {
            timeZone: 'UTC',
            day: 'numeric',
            month: full ? 'long' : 'short',
            year: sameYear ? undefined : 'numeric',
            weekday: full ? 'long' : undefined,
        });
        utcDateFormats.set(key, format);
    }
    return format;
}

export function dateLabel(date: string, today: string, locale: Locale, full = false) {
    return utcDateFormat(locale, full, date.slice(0, 4) === today.slice(0, 4)).format(new Date(date + 'T00:00:00Z'));
}

export async function writeRequest(
    number: number,
    { person, revision }: Pick<PersonalRequest, 'person' | 'revision'>,
    action: Action,
) {
    const method = action === 'clear' ? 'delete' : action === 'save' ? 'post' : 'put';
    const until = typeof action === 'object' ? action.until : action === 'return' ? 'now' : undefined;
    const result = await send(method, '/inbox/' + number, { person, revision, until }, {}, AbortSignal.timeout(15000));
    router.clearHistory();
    return result;
}

export function failure(
    action: Action,
    revision: number,
    today: string,
    current: Pick<PersonalRequest, 'active' | 'until' | 'revision'> | undefined,
): Failure | undefined {
    const date = typeof action === 'object' ? action.until : undefined;
    if (!current) return { message: 'unconfirmed', date };
    if (
        action === 'clear'
            ? !current.active
            : current.active && current.until === (date ? returnDate(date, today) : null)
    )
        return;
    if (current.revision !== revision) return { message: 'requestChanged', date };
    if (action === 'clear') return { message: 'clearFailed' };
    if (action === 'save') return { message: 'saveLaterFailed' };
    if (action === 'return') return { message: 'returnFailed' };
    return { message: 'dateFailed', date };
}
