import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Locale } from '@/types';

const languages: { locale: Locale; label: string }[] = [
    { locale: 'en', label: 'English' },
    { locale: 'es', label: 'Español' },
];

const looks = {
    inside: {
        root: 'my-[3px] gap-[11px] border-y border-[#e1e6ef] px-[11px] py-[9px] text-sub',
        track: 'rounded-[13px] bg-canvas p-[3px]',
        choice: cn(
            'min-h-[33px] px-[9px] max-md:min-h-11 max-md:min-w-[71px] max-md:px-2.5 max-xs:px-1.5',
            'aria-pressed:bg-white aria-pressed:text-blue aria-pressed:shadow-[0_1px_3px_#22376029,0_0_0_1px_#1b376010]',
            'not-aria-pressed:hover:bg-tint not-aria-pressed:hover:text-[#183477]',
        ),
    },
    outside: {
        root: 'ml-auto gap-1.5 text-white max-md:gap-[3px]',
        track: 'gap-0.5 rounded-small',
        choice: cn(
            'min-h-[38px] px-3 max-md:min-h-11 max-md:min-w-0 max-md:px-[9px]',
            'aria-pressed:bg-[#132dba] not-aria-pressed:hover:bg-[#172fb6]',
        ),
    },
};

export function LanguageSwitch({ surface }: { surface: keyof typeof looks }) {
    const { locale, choose } = useLocale();
    const look = looks[surface];

    return (
        <div className={cn('flex items-center text-[14px]', look.root)}>
            <Icon name="globe" />
            <div className={cn('flex flex-1', look.track)}>
                {languages.map((language) => (
                    <button
                        key={language.locale}
                        type="button"
                        lang={language.locale}
                        aria-pressed={locale === language.locale}
                        className={cn(
                            pressable,
                            'flex-1 rounded-small font-[520] aria-pressed:font-[600]',
                            look.choice,
                        )}
                        onClick={() => choose(language.locale)}
                    >
                        {language.label}
                    </button>
                ))}
            </div>
        </div>
    );
}
