import { pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

export function CopyButton({
    copied,
    className,
    onPress,
}: {
    copied: boolean;
    className?: string;
    onPress: () => void;
}) {
    const { copy } = useLocale();

    return (
        <button
            type="button"
            className={cn(
                pressable,
                'gap-1.5 bg-white px-[15px] py-2.5 text-[15px] font-[570] text-[#1435bb] md:hover:bg-sky',
                className,
            )}
            aria-live="polite"
            onClick={onPress}
        >
            <Icon name={copied ? 'check' : 'copy'} />
            {copied ? copy.copied : copy.copy}
        </button>
    );
}
