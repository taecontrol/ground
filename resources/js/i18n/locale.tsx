import { http } from '@inertiajs/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from '@/types';
import { en, type Copy } from './en';
import { es } from './es';

const catalogs: Record<Locale, Copy> = { en, es };

interface LocaleContext {
    locale: Locale;
    copy: Copy;
    choose: (locale: Locale) => void;
}

const Context = createContext<LocaleContext | null>(null);

export function LocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
    const [locale, setLocale] = useState<Locale>(initial);

    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);

    const choose = useCallback((next: Locale) => {
        setLocale(next);
        void http
            .getClient()
            .request({ method: 'put', url: '/locale', data: { locale: next } })
            .catch(() => undefined);
    }, []);

    const value = useMemo(() => ({ locale, copy: catalogs[locale], choose }), [locale, choose]);

    return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLocale(): LocaleContext {
    const context = useContext(Context);
    if (!context) {
        throw new Error('useLocale needs a LocaleProvider');
    }
    return context;
}

export function fill(text: string, values: Record<string, string>): string {
    return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
