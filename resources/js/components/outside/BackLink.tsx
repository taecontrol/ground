import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

export function BackLink({ className, onPress }: { className?: string; onPress: () => void }) {
    const { copy } = useLocale();

    return (
        <button
            type="button"
            className={cn(
                pressable,
                'mx-auto mt-3.5 flex min-h-11 gap-2 px-3.5 text-[16px] hover:bg-[#1535c9]',
                className,
            )}
            onClick={onPress}
        >
            <Icon name="back" />
            {copy.back}
        </button>
    );
}
