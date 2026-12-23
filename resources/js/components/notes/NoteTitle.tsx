import type { ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

interface Props {
    number: number | null;
    title: string;
    active?: boolean;
    highlight?: (text: string) => ReactNode;
}

export function NoteTitle({ number, title, active, highlight }: Props) {
    const { copy } = useLocale();
    const text = title.trim() || copy.untitled;
    return (
        <>
            {number !== null && (
                <>
                    <code
                        className={cn(
                            'mr-1 text-[13px] leading-none font-medium tracking-normal whitespace-nowrap text-sub [overflow-anchor:none]',
                            active && 'text-blue',
                        )}
                    >
                        #{number}
                    </code>{' '}
                </>
            )}
            {highlight ? highlight(text) : text}
        </>
    );
}
