import { cn } from '@/lib/cn';

interface Props {
    as?: 'span' | 'p';
    items: string[];
    stacksOnPhone?: boolean;
    className?: string;
    itemClassName?: string;
    separatorClassName?: string;
}

export function Dotted({
    as: Tag = 'span',
    items,
    stacksOnPhone = false,
    className,
    itemClassName,
    separatorClassName,
}: Props) {
    return (
        <Tag className={cn(stacksOnPhone && 'max-md:grid', className)}>
            {items.map((item, index) => (
                <span
                    key={index}
                    className={cn(
                        index > 0 && "before:mx-[7px] before:content-['·']",
                        index > 0 && stacksOnPhone && 'max-md:before:hidden',
                        index > 0 && separatorClassName,
                        itemClassName,
                    )}
                >
                    {item}
                </span>
            ))}
        </Tag>
    );
}
