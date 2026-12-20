import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { CardState } from '@/types';
import { columnCategories } from './cards';

export function CardStateIcon({ state }: { state: Pick<CardState, 'category'> }) {
    const { copy } = useLocale();
    return <CategoryIcon category={state.category} label={columnCategories(copy)[state.category]} />;
}

export function CategoryIcon({ category, label }: { category: CardState['category']; label?: string }) {
    return (
        <svg
            className={cn('size-6 shrink-0', category === 'pending' ? 'text-sub' : 'text-blue')}
            viewBox="0 0 24 24"
            role={label ? 'img' : undefined}
            aria-label={label}
            aria-hidden={!label}
        >
            <circle
                cx="12"
                cy="12"
                r="8.5"
                stroke="currentColor"
                strokeWidth="1.8"
                fill={category === 'finished' ? 'currentColor' : 'none'}
            />
            {category === 'in_progress' && <path d="M12 6a6 6 0 0 1 0 12Z" fill="currentColor" />}
            {category === 'finished' && (
                <path
                    d="m8 12 2.7 2.7 5.3-5.4"
                    fill="none"
                    stroke="var(--color-surface)"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.9"
                />
            )}
        </svg>
    );
}
