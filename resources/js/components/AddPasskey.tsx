import { Button } from '@ui-sdk/react/button';
import qrcode from 'qrcode-generator';
import { useRef, useState } from 'react';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import { clock } from '@/lib/dates';
import { createPasskey, getPasskey } from '@/lib/passkeys';
import type { NewPairingLink } from '@/types';
import { Icon, type IconName } from './Icon';
import { Message } from './Message';
import { Back, KEYRING, NameField, useTaskFocus } from './PasskeyName';
import { Position } from './Steps';
import { Task } from './Task';

type Stage = 'confirm' | 'where' | 'here' | 'there' | 'create' | 'link';

const UNCONFIRMED = 403;

interface Props {
    replacing: boolean;
    onLink: () => void;
    onAdded: (confirmed: boolean) => Promise<void>;
    onUnclear: () => void;
    onClose: () => void;
}

export function AddPasskey({ replacing, onLink, onAdded, onUnclear, onClose }: Props) {
    const { copy } = useLocale();
    const [stage, setStage] = useState<Stage>('confirm');
    const [name, setName] = useState('');
    const [declined, setDeclined] = useState(false);
    const [link, setLink] = useState<NewPairingLink | null>(null);
    const named = name.trim();
    const steps: Record<Stage, [number, string, IconName]> = {
        confirm: [1, copy.confirmYou, 'shield'],
        where: [2, copy.whereKey, 'key'],
        here: [3, copy.newKeyName, 'key'],
        there: [3, copy.newKeyName, 'key'],
        create: [4, copy.keyTitle, 'key'],
        link: [4, fill(copy.linkFor, { name: named }), 'link'],
    };
    const [step, title, icon] = steps[stage];
    useTaskFocus(stage);

    function go(next: Stage) {
        setDeclined(false);
        setStage(next);
    }

    async function confirm() {
        setDeclined(false);
        const options = await send<Parameters<typeof getPasskey>[0]>('post', '/account/confirmation/options');
        if (!options.ok || !options.body) {
            onUnclear();
            return;
        }
        const credential = await getPasskey(options.body).catch(() => null);
        if (!credential) {
            setDeclined(true);
            return;
        }
        const reply = await send('post', '/account/confirmation', credential);
        if (reply.ok) {
            go('where');
        } else if (reply.status === 422) {
            setDeclined(true);
        } else {
            onUnclear();
        }
    }

    async function createLink() {
        const reply = await send<NewPairingLink>('post', '/account/pairing-links', { name: named });
        if (reply.status === UNCONFIRMED) {
            go('confirm');
            return;
        }
        if (!reply.ok || !reply.body) {
            onUnclear();
            return;
        }
        await refresh(KEYRING);
        setLink(reply.body);
        onLink();
        go('link');
    }

    async function create() {
        setDeclined(false);
        const options = await send<Parameters<typeof createPasskey>[0]>('post', '/account/passkeys/options', {
            name: named,
        });
        if (options.status === UNCONFIRMED) {
            go('confirm');
            return;
        }
        if (!options.ok || !options.body) {
            onUnclear();
            return;
        }
        const credential = await createPasskey(options.body).catch(() => null);
        if (!credential) {
            setDeclined(true);
            return;
        }
        const reply = await send('post', '/account/passkeys', credential);
        if (reply.status === UNCONFIRMED) {
            go('confirm');
            return;
        }
        await onAdded(reply.ok);
    }

    return (
        <Task kind="invite" title={title} icon={icon} staysOpen={stage === 'link'} onClose={onClose}>
            <div className="key-step" key={stage}>
                <Position number={step} total={4} />
                {stage === 'confirm' && (
                    <div className="choices">
                        <Button className="action blue" pendingAnnouncement={copy.confirming} onClick={confirm}>
                            {copy.useKey}
                        </Button>
                        {declined && (
                            <p className="stopped" role="status">
                                {copy.nothingChanged}
                            </p>
                        )}
                        <button type="button" className="action cancel" onClick={onClose}>
                            {copy.cancel}
                        </button>
                    </div>
                )}
                {stage === 'where' && (
                    <div className="paths">
                        {(['here', 'there'] as const).map((place) => (
                            <button type="button" className="action" key={place} onClick={() => go(place)}>
                                <Icon name={place === 'here' ? 'key' : 'link'} />
                                <strong>{place === 'here' ? copy.keyHere : copy.keyThere}</strong>
                                <Icon name="next" />
                            </button>
                        ))}
                    </div>
                )}
                {(stage === 'here' || stage === 'there') && (
                    <>
                        <p className="only">
                            {fill(copy.keyHint, {
                                example: stage === 'here' ? copy.keyExampleHere : copy.keyExampleThere,
                            })}
                        </p>
                        {stage === 'there' && replacing && <p className="replacement">{copy.linkReplaces}</p>}
                        <NameField
                            value={name}
                            action={stage === 'here' ? copy.next : copy.createPairingLink}
                            onChange={setName}
                            onSave={stage === 'here' ? () => go('create') : createLink}
                            onBack={() => go('where')}
                        />
                    </>
                )}
                {stage === 'create' && (
                    <>
                        <div className="subject">
                            <strong>{named}</strong>
                        </div>
                        {declined && <Message problem>{copy.cancelled}</Message>}
                        <div className="choices">
                            <Button className="action blue" pendingAnnouncement={copy.confirming} onClick={create}>
                                {copy.createKey}
                            </Button>
                            <Back onPress={() => go('here')} />
                        </div>
                    </>
                )}
                {stage === 'link' && link && <Handoff link={link} onClose={onClose} />}
            </div>
        </Task>
    );
}

function Handoff({ link, onClose }: { link: NewPairingLink; onClose: () => void }) {
    const { copy } = useLocale();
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
            selection.selectAllChildren(address.current);
            if (!document.execCommand('copy')) {
                setResult('failed');
                return;
            }
            selection.removeAllRanges();
        }
        setResult('copied');
    }

    return (
        <>
            <p className="only">{copy.linkPrivate}</p>
            <p className="link-dates">
                <time dateTime={link.expires_at}>{fill(copy.linkExpires, { time: clock(link.expires_at) })}</time>
            </p>
            <Code text={link.url} />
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
        </>
    );
}

const QUIET_ZONE = 4;

function Code({ text }: { text: string }) {
    const { copy } = useLocale();
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const modules = code.getModuleCount();
    const size = modules + 2 * QUIET_ZONE;
    let path = '';
    for (let row = 0; row < modules; row++) {
        for (let column = 0; column < modules; column++) {
            if (code.isDark(row, column)) {
                path += `M${column} ${row}h1v1h-1Z`;
            }
        }
    }

    return (
        <svg
            role="img"
            aria-label={copy.linkScan}
            className="pair-code"
            width={size * 4}
            height={size * 4}
            viewBox={`${-QUIET_ZONE} ${-QUIET_ZONE} ${size} ${size}`}
            shapeRendering="crispEdges"
        >
            <path fill="currentColor" d={path} />
        </svg>
    );
}
