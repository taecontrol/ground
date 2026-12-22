import { pressable, segmentSize } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Locale } from '@/types';

const languages = { en: 'English', es: 'Español' };

export function LanguageSwitch({ surface }: { surface: 'inside' | 'outside' }) {
    const { locale, choose, copy } = useLocale();
    const locales = Object.keys(languages) as Locale[];
    if (surface === 'inside') {
        return (
            <label className="relative flex h-9 flex-1 items-center justify-between gap-1 rounded-button bg-tint px-2 text-[14px] font-medium hover:bg-hover has-focus-visible:outline-2 has-focus-visible:outline-focus md:has-focus-visible:outline-offset-2 touch-target:h-11">
                <Icon name="globe" className="size-[18px]" />
                <span aria-hidden lang={locale}>
                    {languages[locale]}
                </span>
                <Icon name="expand" className="size-4" />
                <select
                    aria-label={copy.language}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    value={locale}
                    onChange={(event) => choose(event.target.value as Locale)}
                >
                    {locales.map((language) => (
                        <option key={language} lang={language} value={language}>
                            {languages[language]}
                        </option>
                    ))}
                </select>
            </label>
        );
    }

    return (
        <div className="ml-auto flex items-center gap-1.5 text-[14px] text-white max-md:gap-[3px]">
            <Icon name="globe" />
            <div className="flex flex-1 gap-0.5 rounded-small">
                {locales.map((language) => (
                    <button
                        key={language}
                        type="button"
                        lang={language}
                        aria-pressed={locale === language}
                        className={cn(
                            pressable,
                            segmentSize,
                            'flex-1 rounded-small px-3 font-medium not-aria-pressed:hover:bg-field aria-pressed:bg-field aria-pressed:font-bold max-md:px-[9px]',
                        )}
                        onClick={() => choose(language)}
                    >
                        {languages[language]}
                    </button>
                ))}
            </div>
        </div>
    );
}
