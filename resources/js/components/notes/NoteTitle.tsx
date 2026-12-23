import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

interface Props {
    number: number | null;
    title: string;
    active?: boolean;
}

export function NoteTitle({ number, title, active }: Props) {
    const { copy } = useLocale();
    return (
        <>
            {number !== null && (
                <>
                    <code
                        className={cn(
                            'mr-1 text-[13px] leading-none font-medium tracking-normal whitespace-nowrap text-sub',
                            active && 'text-blue',
                        )}
                    >
                        #{number}
                    </code>{' '}
                </>
            )}
            {title.trim() || copy.untitled}
        </>
    );
}
