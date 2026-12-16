import { useRef, useState } from 'react';
import { useLocale } from '@/i18n/locale';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { Button } from './Button';
import { DialogActions } from './Dialog';
import { Icon } from './Icon';

export function CopyableLink({ url, className, onDone }: { url: string; className?: string; onDone: () => void }) {
    const { copy } = useLocale();
    const address = useRef<HTMLElement>(null);
    const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

    async function copyLink() {
        setResult((await copyText(url, address.current)) ? 'copied' : 'failed');
    }

    return (
        <>
            <code
                ref={address}
                className={cn(
                    'mt-[19px] block rounded-field bg-tint p-[15px] text-left text-[14px] leading-[1.55] break-all text-deep select-all',
                    className,
                )}
            >
                {url}
            </code>
            {result === 'failed' && (
                <p className="mt-[9px] text-[15px] text-red" role="alert">
                    {copy.copyFallback}
                </p>
            )}
            <DialogActions>
                <Button variant="primary" size="lg" aria-live="polite" onClick={() => void copyLink()}>
                    <Icon name={result === 'copied' ? 'check' : 'copy'} />
                    {result === 'copied' ? copy.copied : copy.copyLink}
                </Button>
                <Button variant="ghost" size="lg" onClick={onDone}>
                    {copy.done}
                </Button>
            </DialogActions>
        </>
    );
}
