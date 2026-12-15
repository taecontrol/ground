import type { Locale } from '@/types';

export function day(moment: string, locale: Locale): string {
    return new Date(moment).toLocaleDateString(locale === 'es' ? 'es' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}
