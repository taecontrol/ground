import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Locale, SharedProps } from '@/types';
import { en, type Copy } from './en';
import { es } from './es';

const LONGEST_COOKIE_SECONDS = 400 * 24 * 60 * 60;

const catalogs: Record<Locale, Copy> = { en, es };

interface LocaleContext {
    locale: Locale;
    copy: Copy;
    choose: (locale: Locale) => void;
}

const Context = createContext<LocaleContext | null>(null);

export function chosenLocale(): Locale | null {
    const chosen = /(?:^|; )ground_locale=(en|es)(?:;|$)/.exec(document.cookie);

    return chosen ? (chosen[1] as Locale) : null;
}

export function LocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
    const [locale, setLocale] = useState<Locale>(initial);

    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);

    const choose = useCallback((next: Locale) => {
        setLocale(next);
        const secure = window.location.protocol === 'https:' ? '; secure' : '';
        document.cookie = `ground_locale=${next}; path=/; max-age=${LONGEST_COOKIE_SECONDS}; samesite=lax${secure}`;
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

export function accessNotice(copy: Copy, provider: SharedProps['search_provider']): string {
    if (!provider) return copy.operatorAccess;
    return [copy.operatorAccess, provider === 'openrouter' ? copy.openRouterSearch : copy.localSearch].join(' ');
}
