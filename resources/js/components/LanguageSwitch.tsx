import { useLocale } from '@/i18n/locale';
import type { Locale } from '@/types';
import { Icon } from './Icon';

const languages: { locale: Locale; label: string }[] = [
    { locale: 'en', label: 'English' },
    { locale: 'es', label: 'Español' },
];

export function LanguageSwitch() {
    const { locale, choose } = useLocale();

    return (
        <div className="language">
            <Icon name="globe" />
            <div>
                {languages.map((language) => (
                    <button
                        key={language.locale}
                        type="button"
                        lang={language.locale}
                        aria-pressed={locale === language.locale}
                        onClick={() => choose(language.locale)}
                    >
                        {language.label}
                    </button>
                ))}
            </div>
        </div>
    );
}
