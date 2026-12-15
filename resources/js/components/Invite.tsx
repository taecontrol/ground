import { Button } from '@ui-sdk/react/button';
import { useRef, useState } from 'react';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { day } from '@/lib/dates';
import type { NewLink } from '@/types';
import { Icon } from './Icon';
import { Task } from './Task';

export function CreateLink({ onCreated }: { onCreated: (link: NewLink | null) => void }) {
    const { copy } = useLocale();

    async function create() {
        const reply = await send<NewLink>('post', '/invites');
        onCreated(reply.ok ? reply.body : null);
    }

    return (
        <Button id="create" className="action blue" pendingAnnouncement={copy.createLink} onClick={create}>
            <Icon name="add" />
            {copy.createLink}
        </Button>
    );
}

export function InviteDialog({ link, onClose }: { link: NewLink; onClose: () => void }) {
    const { copy, locale } = useLocale();
    const address = useRef<HTMLElement>(null);
    const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(link.url);
        } catch {
            const selection = window.getSelection();
            if (!address.current || !selection) {
                setResult('failed');
                return;
            }
            const range = document.createRange();
            range.selectNodeContents(address.current);
            selection.removeAllRanges();
            selection.addRange(range);
            if (!document.execCommand('copy')) {
                setResult('failed');
                return;
            }
            selection.removeAllRanges();
        }
        setResult('copied');
    }

    return (
        <Task kind="invite" title={copy.newLink} icon="link" staysOpen onClose={onClose}>
            <p className="only">{copy.once}</p>
            <p className="link-dates">
                <span>{copy.single}</span>
                <span>{fill(copy.expires, { date: day(link.expires_at, locale) })}</span>
            </p>
            <code ref={address} className="address">
                {link.url}
            </code>
            {result === 'failed' && (
                <p className="warning" role="alert">
                    {copy.copyFallback}
                </p>
            )}
            <div className="choices">
                <button type="button" className="action blue" onClick={copyLink} aria-live="polite">
                    <Icon name={result === 'copied' ? 'check' : 'copy'} />
                    {result === 'copied' ? copy.copied : copy.copyLink}
                </button>
                <button type="button" className="action cancel" onClick={onClose}>
                    {copy.done}
                </button>
            </div>
        </Task>
    );
}
