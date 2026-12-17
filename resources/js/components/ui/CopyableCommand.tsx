import { useRef, useState } from 'react';
import { useLocale } from '@/i18n/locale';
import { copyText } from '@/lib/clipboard';
import { Button } from './Button';
import { Icon } from './Icon';

interface Props {
    text: string;
    label: string;
    copied: boolean;
    onCopy: (text: string) => void;
}

export function CopyableCommand({ text, label, copied, onCopy }: Props) {
    const { copy } = useLocale();
    const line = useRef<HTMLElement>(null);
    const [manual, setManual] = useState('');
    const lastWord = text.lastIndexOf(' ') + 1;

    async function copyCommand() {
        const success = await copyText(text, line.current).catch(() => false);
        setManual(success ? '' : text);
        onCopy(success ? text : '');
    }

    return (
        <div
            role="group"
            aria-label={label}
            className="@container mb-2 flex flex-wrap items-center gap-2.5 rounded-pane bg-deep py-2.5 pr-2.5 pl-5 text-left max-md:rounded-field max-md:pl-4"
        >
            <code
                ref={line}
                className="min-w-0 flex-1 text-[17px] wrap-anywhere select-all @max-[28rem]:text-[16px] @max-[16rem]:text-[15px]"
            >
                {text.slice(0, lastWord)}
                <span className="font-semibold whitespace-nowrap">{text.slice(lastWord)}</span>
            </code>
            <Button
                variant="outsideOutline"
                title={copied ? copy.copied : copy.copyCommand}
                className="w-11 flex-none gap-1.5 px-0 @min-[28rem]:w-42"
                onClick={copyCommand}
            >
                <Icon name={copied ? 'check' : 'copy'} />
                <span className="@max-[28rem]:sr-only">{copied ? copy.copied : copy.copyCommand}</span>
            </Button>
            <span className="sr-only" role="status">
                {copied && copy.copied}
            </span>
            {manual === text && (
                <p role="alert" className="basis-full text-white">
                    {copy.copyCommandManually}
                </p>
            )}
        </div>
    );
}
