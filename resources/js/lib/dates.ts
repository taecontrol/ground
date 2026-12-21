import type { Locale } from '@/types';

const dayFormats: Record<Locale, Intl.DateTimeFormat> = {
    en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    es: new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' }),
};

const clockFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export function day(moment: string, locale: Locale): string {
    return dayFormats[locale].format(new Date(moment));
}

export function dueDate(date: string, locale: Locale) {
    return day(date + 'T12:00:00', locale);
}

export function clock(moment: string): string {
    return clockFormat.format(new Date(moment));
}
