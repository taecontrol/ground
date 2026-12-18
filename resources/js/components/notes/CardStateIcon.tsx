import { cn } from '@/lib/cn';
import type { CardState } from '@/types';

export function CardStateIcon({ state }: { state: CardState }) {
    return (
        <svg
            className={cn('size-6', !state.finished && state.id === 1 ? 'text-sub' : 'text-blue')}
            viewBox="0 0 24 24"
            aria-hidden
        >
            <circle
                cx="12"
                cy="12"
                r="8.5"
                stroke="currentColor"
                strokeWidth="1.8"
                fill={state.finished ? 'currentColor' : 'none'}
            />
            {!state.finished && state.id === 2 && <path d="M12 6a6 6 0 0 1 0 12Z" fill="currentColor" />}
            {state.finished && (
                <path
                    d="m8 12 2.7 2.7 5.3-5.4"
                    fill="none"
                    stroke="white"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.9"
                />
            )}
        </svg>
    );
}
