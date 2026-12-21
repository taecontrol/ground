import qrcode from 'qrcode-generator';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { CopyableLink } from '@/components/ui/CopyableLink';
import {
    Dialog,
    DialogActions,
    DialogSubject,
    dialogDetail,
    dialogNote,
    dialogSubjectName,
    useDialogFocus,
} from '@/components/ui/Dialog';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { StepCount } from '@/components/ui/StepCount';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock } from '@/lib/dates';
import { createPasskey, getPasskey, passkeyNameInput } from '@/lib/passkeys';
import type { NewPairingLink } from '@/types';
import { Back, NameField } from './NameField';

type Stage = 'confirm' | 'where' | 'here' | 'there' | 'create' | 'link';

const UNCONFIRMED = 403;

interface Props {
    children: ReactNode;
    link: NewPairingLink | null;
    replacing: boolean;
    onLink: (link: NewPairingLink) => void;
    onAdded: (name: string) => Promise<void>;
    onUnclear: () => Promise<void>;
    onStep: () => void;
    onClose: () => void;
}

export function AddPasskey({ link, replacing, onLink, onAdded, onUnclear, onStep, onClose, children }: Props) {
    const { copy } = useLocale();
    const [stage, setStage] = useState<Stage>('confirm');
    const [name, setName] = useState('');
    const [declined, setDeclined] = useState(false);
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
    useDialogFocus(stage);

    function go(next: Stage) {
        setDeclined(false);
        onStep();
        setStage(next);
    }

    async function confirm() {
        setDeclined(false);
        const options = await send<Parameters<typeof getPasskey>[0]>('post', '/account/confirmation/options');
        if (!options.ok || !options.body) {
            await onUnclear();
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
            await onUnclear();
        }
    }

    async function createLink() {
        const reply = await send<NewPairingLink>('post', '/account/pairing-links', { name: named });
        if (reply.status === UNCONFIRMED) {
            go('confirm');
            return;
        }
        if (!reply.ok || !reply.body) {
            await onUnclear();
            return;
        }
        go('link');
        onLink(reply.body);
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
            await onUnclear();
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
        await onAdded(named);
    }

    return (
        <Dialog title={title} icon={icon} clearsClose staysOpen={stage === 'link'} onClose={onClose}>
            <div
                key={stage}
                className="motion-safe:*:not-data-[slot=message]:not-data-[slot=step-count]:animate-[open_150ms_ease-out]"
            >
                <StepCount
                    number={step}
                    total={4}
                    className="absolute top-(--inset) left-(--inset) m-0 max-md:top-[30px]"
                />
                {stage === 'confirm' && (
                    <>
                        {declined && (
                            <p className="mt-2 text-[15px] max-md:text-[14px]" role="status">
                                {copy.nothingChanged}
                            </p>
                        )}
                        <DialogActions>
                            <Button variant="ghost" onClick={() => onClose()}>
                                {copy.cancel}
                            </Button>
                            <Button variant="primary" pendingAnnouncement={copy.confirming} onClick={confirm}>
                                {copy.useKey}
                            </Button>
                        </DialogActions>
                    </>
                )}
                {stage === 'where' && (
                    <div className="mt-[23px] mb-3 grid gap-2.5">
                        {(['here', 'there'] as const).map((place) => (
                            <Button
                                key={place}
                                className="justify-start gap-3.5 p-4 text-left"
                                onClick={() => go(place)}
                            >
                                <Icon name={place === 'here' ? 'key' : 'link'} className="size-[23px] text-blue" />
                                <strong className="flex-1 text-[17px] font-semibold">
                                    {place === 'here' ? copy.keyHere : copy.keyThere}
                                </strong>
                                <Icon name="next" />
                            </Button>
                        ))}
                    </div>
                )}
                {(stage === 'here' || stage === 'there') && (
                    <>
                        <p className={cn(dialogNote, 'text-balance')}>
                            {fill(copy.keyHint, {
                                example: stage === 'here' ? copy.keyExampleHere : copy.keyExampleThere,
                            })}
                        </p>
                        {stage === 'there' && replacing && <p className="mt-3">{copy.linkReplaces}</p>}
                        <NameField
                            value={name}
                            action={stage === 'here' ? copy.next : copy.createPairingLink}
                            onChange={(value) => setName(passkeyNameInput(value))}
                            onSave={stage === 'here' ? () => go('create') : createLink}
                            onBack={() => go('where')}
                        />
                    </>
                )}
                {stage === 'create' && (
                    <>
                        <DialogSubject className="text-blue">
                            <strong className={dialogSubjectName}>{named}</strong>
                        </DialogSubject>
                        {children}
                        {declined && (
                            <Message problem className="mt-[18px]">
                                {copy.cancelled}
                            </Message>
                        )}
                        <DialogActions>
                            <Back onPress={() => go('here')} />
                            <Button variant="primary" pendingAnnouncement={copy.confirming} onClick={create}>
                                {copy.createKey}
                            </Button>
                        </DialogActions>
                    </>
                )}
                {stage !== 'create' && children}
                {stage === 'link' && link && <Handoff link={link} onClose={onClose} />}
            </div>
        </Dialog>
    );
}

function Handoff({ link, onClose }: { link: NewPairingLink; onClose: () => void }) {
    const { copy } = useLocale();

    return (
        <>
            <p className={cn(dialogNote, 'text-balance')}>{copy.linkPrivate}</p>
            <p className={dialogDetail}>
                <time dateTime={link.expires_at}>{fill(copy.linkExpires, { time: clock(link.expires_at) })}</time>
            </p>
            <Code text={link.url} />
            <CopyableLink url={link.url} className="mt-0.5" onDone={onClose} />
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
            className="mx-auto mt-1 h-auto max-w-full bg-white text-night"
            width={size * 4}
            height={size * 4}
            viewBox={`${-QUIET_ZONE} ${-QUIET_ZONE} ${size} ${size}`}
            shapeRendering="crispEdges"
        >
            <path fill="currentColor" d={path} />
        </svg>
    );
}
