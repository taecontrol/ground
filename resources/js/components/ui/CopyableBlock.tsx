import { useRef, useState } from 'react';
import { useLocale } from '@/i18n/locale';
import { copyText } from '@/lib/clipboard';
import { Button } from './Button';
import { DialogActions } from './Dialog';
import { Icon } from './Icon';

interface Props {
    text: string;
    label: string;
    action: string;
    hint: string;
}

export function CopyableBlock({ text, label, action, hint }: Props) {
    const { copy } = useLocale();
    const block = useRef<HTMLPreElement>(null);
    const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

    async function copyBlock() {
        const copied = await copyText(text, block.current).catch(() => false);
        if (!copied && block.current) window.getSelection()?.selectAllChildren(block.current);
        setResult(copied ? 'copied' : 'failed');
    }

    return (
        <>
            <pre
                ref={block}
                lang="en"
                aria-label={label}
                className="mt-3 rounded-field bg-tint p-[15px] font-mono text-[14px] leading-[1.6] wrap-anywhere whitespace-pre-wrap text-deep select-all max-md:text-[13px]"
            >
                {text}
            </pre>
            <p className="mt-2 text-[14px] leading-[1.45]">{hint}</p>
            {result === 'failed' && (
                <p className="mt-[9px] text-[15px] text-red" role="alert">
                    {copy.copyBlockFailed}
                </p>
            )}
            <DialogActions className="mt-4">
                <Button variant="primary" aria-live="polite" onClick={copyBlock}>
                    <Icon name={result === 'copied' ? 'check' : 'copy'} />
                    {result === 'copied' ? copy.copied : action}
                </Button>
            </DialogActions>
        </>
    );
}
