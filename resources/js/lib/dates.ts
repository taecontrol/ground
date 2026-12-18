import type { Locale } from '@/types';

export function day(moment: string, locale: Locale): string {
    return new Date(moment).toLocaleDateString(locale === 'es' ? 'es' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}

export function dueDate(date: string, locale: Locale) {
    return day(date + 'T12:00:00', locale);
}

export function clock(moment: string): string {
    return new Date(moment).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
