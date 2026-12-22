import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { SegmentedChoice } from '@/components/ui/SegmentedChoice';
import { useLocale } from '@/i18n/locale';
import { matchSystemBars } from '@/lib/systemBars';

type Theme = 'system' | 'light' | 'dark';

const icons = { system: 'monitor', light: 'sun', dark: 'moon' } as const;

const STORAGE_KEY = 'ground.theme';

function themeOf(scheme: string | null | undefined): Theme {
    return scheme === 'light' || scheme === 'dark' ? scheme : 'system';
}

export function ThemeSwitch() {
    const { copy } = useLocale();
    const [theme, setTheme] = useState<Theme>('system');

    function apply(next: Theme) {
        document.documentElement.dataset.theme = next;
        matchSystemBars();
        setTheme(next);
    }

    useEffect(() => {
        setTheme(themeOf(document.documentElement.dataset.theme));
        function sync(event: StorageEvent) {
            if (event.key !== STORAGE_KEY && event.key !== null) return;
            apply(themeOf(event.newValue));
        }
        window.addEventListener('storage', sync);
        return () => window.removeEventListener('storage', sync);
    }, []);

    function choose(next: Theme) {
        apply(next);
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch {
            return;
        }
    }

    return (
        <SegmentedChoice
            label={copy.theme}
            options={{ system: copy.system, light: copy.light, dark: copy.dark }}
            value={theme}
            iconOnly
            icon={(value) => <Icon name={icons[value]} />}
            onChange={choose}
        />
    );
}
