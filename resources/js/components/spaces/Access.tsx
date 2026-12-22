import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Visibility } from '@/types';

export function Access({ visibility, compact = false }: { visibility: Visibility; compact?: boolean }) {
    const { copy } = useLocale();
    const open = visibility === 'open';
    const name = open ? copy.open : copy.membersOnly;

    return (
        <span
            title={compact ? name : undefined}
            className="relative inline-flex items-center gap-1.5 whitespace-nowrap"
        >
            <Icon name={open ? 'globe' : 'lock'} className="size-[17px]" />
            <span className={cn(compact && 'sr-only')}>{name}</span>
        </span>
    );
}
