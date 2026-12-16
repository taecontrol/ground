import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

export function StepCount({ number, total, className }: { number: number; total: number; className?: string }) {
    const { copy } = useLocale();

    return (
        <p
            data-slot="step-count"
            className={cn('mb-3 font-mono text-[14px] leading-[1.45] font-medium tracking-[0.045em]', className)}
        >
            <span className="sr-only">{copy.step} </span>
            {fill(copy.count, { n: String(number), total: String(total) })}
        </p>
    );
}
