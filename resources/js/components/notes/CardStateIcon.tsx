import { cn } from '@/lib/cn';
import type { CardState } from '@/types';

export function CardStateIcon({ state }: { state: CardState }) {
    return (
        <CategoryIcon
            category={
                state.finished ? 'finished' : state.id === 2 ? 'in_progress' : state.id === 1 ? 'pending' : 'custom'
            }
        />
    );
}

export function CategoryIcon({ category }: { category: 'pending' | 'in_progress' | 'finished' | 'custom' }) {
    return (
        <svg
            className={cn('size-6', category === 'pending' ? 'text-sub' : 'text-blue')}
            viewBox="0 0 24 24"
            aria-hidden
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
