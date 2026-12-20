import { send } from '@/lib/api';
import type { Locale, PersonalRequest } from '@/types';

export type Action = 'save' | 'clear' | 'return' | { until: string };
export type Failure = {
    message: 'requestChanged' | 'clearFailed' | 'unconfirmed' | 'dateFailed' | 'saveLaterFailed' | 'returnFailed';
    date?: string;
};

export function dateLabel(date: string, today: string, locale: Locale, full = false) {
    return new Date(date + 'T00:00:00Z').toLocaleDateString(locale === 'es' ? 'es' : 'en-GB', {
        timeZone: 'UTC',
        day: 'numeric',
        month: full ? 'long' : 'short',
        year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
        weekday: full ? 'long' : undefined,
    });
}

export function writeRequest(
    number: number,
    { person, revision, today }: Pick<PersonalRequest, 'person' | 'revision' | 'today'>,
    action: Action,
) {
    const method = action === 'clear' ? 'delete' : action === 'save' ? 'post' : 'put';
    const until = typeof action === 'object' ? action.until : action === 'return' ? today : undefined;
    return send(method, '/inbox/' + number, { person, revision, until }, {}, AbortSignal.timeout(15000));
}

export function failure(
    action: Action,
    revision: number,
    current: Pick<PersonalRequest, 'active' | 'until' | 'revision'> | undefined,
): Failure | undefined {
    const date = typeof action === 'object' ? action.until : undefined;
    if (!current) return { message: 'unconfirmed', date };
    if (action === 'clear' ? !current.active : current.active && current.until === (date ?? null)) return;
    if (current.revision !== revision) return { message: 'requestChanged', date };
    if (action === 'clear') return { message: 'clearFailed' };
    if (action === 'save') return { message: 'saveLaterFailed' };
    if (action === 'return') return { message: 'returnFailed' };
    return { message: 'dateFailed', date };
}
