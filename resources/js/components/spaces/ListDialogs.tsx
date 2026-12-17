import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, useDialogFocus } from '@/components/ui/Dialog';
import { Dotted } from '@/components/ui/Dotted';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { RowText } from '@/components/ui/Row';
import { fill, useLocale } from '@/i18n/locale';
import { land, problemOf, reread, send, type Problem } from '@/lib/api';
import { day } from '@/lib/dates';
import { closeOver, openOver, stepBack } from '@/lib/overlay';
import type { TrashedSpace, Unclaimed } from '@/types';
import { Access } from './Access';

const DELETED = '/spaces/deleted';
const back = () => stepBack('/spaces');
const close = () => closeOver('/');

export function TrashDialog({ trash, purging }: { trash: TrashedSpace[]; purging: string | null }) {
    const { copy, locale } = useLocale();
    const [problem, setProblem] = useState<Problem | null>(null);
    const confirming = trash.find((space) => space.id === purging) ?? null;
    const alert = problem && (
        <Message problem className="mt-4">
            {copy[problem]}
        </Message>
    );
    useDialogFocus(confirming ? 'purge' : 'deleted');

    async function restore(space: TrashedSpace) {
        const reply = await send('put', `${DELETED}/${space.id}`);
        router.clearHistory();
        setProblem(problemOf(reply, await reread()));
    }

    async function purge(space: TrashedSpace) {
        const reply = await send('delete', `${DELETED}/${space.id}`);
        router.clearHistory();
        if (reply.ok) {
            setProblem((await land(DELETED)) ? null : 'unconfirmed');
        } else {
            setProblem(problemOf(reply, await reread()));
        }
    }

    if (confirming) {
        return (
            <Dialog title={copy.purgeTitle} align="start" width="form" onBack={() => stepBack(DELETED)} onClose={close}>
                {alert}
                <p className="mt-4 text-ink">{fill(copy.purgeEffect, { name: confirming.name })}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={() => stepBack(DELETED)}>
                        {copy.cancel}
                    </Button>
                    <Button variant="danger" pendingAnnouncement={copy.deleteForever} onClick={() => purge(confirming)}>
                        {copy.deleteForever}
                    </Button>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog title={copy.deletedSpaces} align="start" width="form" onBack={back} onClose={close}>
            {alert}
            <p className="mt-3 text-[15px]">{trash.length > 0 ? copy.deletedNote : copy.noDeleted}</p>
            {trash.length > 0 && (
                <ul className="mt-4 divide-y divide-rule border-t border-rule">
                    {trash.map((space) => (
                        <li key={space.id} className="py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <strong className="text-[17px] font-semibold wrap-anywhere">{space.name}</strong>
                                <span className="inline-flex text-[14px] text-sub">
                                    <Access visibility={space.visibility} />
                                </span>
                            </div>
                            <Dotted
                                as="p"
                                className="mt-1 text-[14px]"
                                items={[
                                    ...(space.deleted_by ? [fill(copy.deletedBy, { name: space.deleted_by })] : []),
                                    day(space.deleted_at, locale),
                                ]}
                            />
                            <div className="mt-3 flex flex-wrap gap-1">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    aria-label={`${copy.restore} ${space.name}`}
                                    pendingAnnouncement={copy.restore}
                                    onClick={() => restore(space)}
                                >
                                    <Icon name="undo" />
                                    {copy.restore}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-red hover:bg-blush"
                                    aria-label={`${copy.deleteForever} ${space.name}`}
                                    onClick={() => openOver(`${DELETED}/${space.id}`)}
                                >
                                    {copy.deleteForever}
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </Dialog>
    );
}

export function UnattendedDialog({ unclaimed }: { unclaimed: Unclaimed }) {
    const { copy, locale } = useLocale();
    const [problem, setProblem] = useState<Problem | null>(null);

    async function claim(id: string) {
        const reply = await send('put', `/spaces/unattended/${id}`);
        router.clearHistory();
        if (reply.ok) {
            setProblem((await land(`/spaces/${id}/history`)) ? null : 'unconfirmed');
        } else {
            setProblem(problemOf(reply, await reread()));
        }
    }

    return (
        <Dialog title={copy.unattended} align="start" width="form" onBack={back} onClose={close}>
            {problem && (
                <Message problem className="mt-4">
                    {copy[problem]}
                </Message>
            )}
            <p className="mt-3 text-[15px]">{unclaimed.spaces.length > 0 ? copy.unattendedNote : copy.noUnattended}</p>
            {unclaimed.spaces.length > 0 && (
                <ul className="mt-4 divide-y divide-rule border-t border-rule">
                    {unclaimed.spaces.map((space) => (
                        <li key={space.id} className="flex items-center gap-2 py-4">
                            <RowText title={space.name}>
                                {space.since && (
                                    <span className="text-[14px] text-sub">
                                        {fill(copy.nobodySince, { date: day(space.since, locale) })}
                                    </span>
                                )}
                            </RowText>
                            <Button
                                size="sm"
                                variant="secondary"
                                className="flex-none text-blue"
                                aria-label={fill(copy.claimNamed, { name: space.name })}
                                pendingAnnouncement={copy.claim}
                                onClick={() => claim(space.id)}
                            >
                                {copy.claim}
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </Dialog>
    );
}
