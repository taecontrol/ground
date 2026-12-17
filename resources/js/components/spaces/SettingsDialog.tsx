import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogSubject, dialogDetail, dialogSubjectName, useDialogFocus } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { reread, send } from '@/lib/api';
import { leaveNote } from '@/lib/overlay';
import type { ShownSpace } from '@/types';
import { Access } from './Access';

type Review = 'open' | 'close' | 'delete';

interface Props {
    space: ShownSpace;
    community: string;
    onClose: () => void;
}

export function SettingsDialog({ space, community, onClose }: Props) {
    const { copy } = useLocale();
    const [review, setReview] = useState<Review | null>(null);
    const [name, setName] = useState(space.name);
    const [purpose, setPurpose] = useState(space.purpose ?? '');
    const [unnamed, setUnnamed] = useState(false);
    const [problem, setProblem] = useState<'actionFailed' | 'unconfirmed' | null>(null);
    const open = space.visibility === 'open';
    const base = `/spaces/${space.id}`;
    const dirty = name.trim() !== space.name || purpose.trim() !== (space.purpose ?? '');
    const values = { community, name: space.name };
    useDialogFocus(review ?? 'settings');

    async function settle(ok: boolean) {
        router.clearHistory();
        const fresh = await reread();
        setProblem(!fresh ? 'unconfirmed' : ok ? null : 'actionFailed');
        setReview(null);
    }

    async function save() {
        if (!name.trim()) {
            setUnnamed(true);
            document.getElementById('space-name')?.focus();
            return;
        }
        const reply = await send('put', base, { name: name.trim(), purpose: purpose.trim() || null });
        if (reply.ok) {
            setName(name.trim());
            setPurpose(purpose.trim());
        }
        await settle(reply.ok);
        document.querySelector<HTMLElement>('dialog h2')?.focus({ preventScroll: true });
    }

    async function leaveFor(note: string | null) {
        router.clearHistory();
        if (note) {
            leaveNote(note);
        }
        router.visit('/spaces', { replace: true });
    }

    async function decide() {
        if (review === 'delete') {
            const reply = await send('delete', base);
            return reply.ok ? leaveFor(null) : settle(false);
        }
        const reply = await send<{ still_visible: boolean }>('put', `${base}/visibility`, {
            visibility: review === 'open' ? 'open' : 'members_only',
        });
        if (reply.ok && reply.body?.still_visible === false) {
            return leaveFor(fill(copy.nowMembersOnly, values));
        }
        return settle(reply.ok);
    }

    if (review) {
        const reviews = {
            open: { title: fill(copy.openTitle, values), effect: fill(copy.openReview, values), action: copy.openTo },
            close: {
                title: copy.closeTitle,
                effect: space.on_list
                    ? fill(copy.closeReviewMember, values)
                    : space.people.length > 0
                      ? copy.closeReviewOutsider
                      : copy.closeReviewEmpty,
                action: copy.makeMembersOnly,
            },
            delete: { title: copy.deleteSpaceTitle, effect: copy.deleteSpaceEffect, action: copy.deleteSpace },
        };
        const chosen = reviews[review];

        return (
            <Dialog title={chosen.title} align="start" width="form" onBack={() => setReview(null)} onClose={onClose}>
                <DialogSubject className="mt-4">
                    <strong className={dialogSubjectName}>{space.name}</strong>
                    {space.purpose && <p className={dialogDetail}>{space.purpose}</p>}
                </DialogSubject>
                <p className="mt-3 text-ink">{chosen.effect}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={() => setReview(null)}>
                        {copy.cancel}
                    </Button>
                    <Button
                        variant={review === 'delete' ? 'danger' : 'primary'}
                        pendingAnnouncement={fill(chosen.action, values)}
                        onClick={decide}
                    >
                        {fill(chosen.action, values)}
                    </Button>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog title={copy.spaceSettings} align="start" width="form" onClose={onClose}>
            {problem && (
                <Message problem className="mt-4">
                    {copy[problem]}
                </Message>
            )}
            {space.on_list ? (
                <div className="mt-5 grid gap-4">
                    <TextField
                        name="space-name"
                        label={copy.name}
                        autoComplete="off"
                        maxLength={80}
                        value={name}
                        error={unnamed ? copy.spaceNameRequired : null}
                        onChange={(value) => {
                            setName(value);
                            setUnnamed(false);
                        }}
                        onSubmit={save}
                    />
                    <TextField
                        name="space-purpose"
                        label={
                            <>
                                {copy.purpose} <span className="font-normal text-sub">{copy.optional}</span>
                            </>
                        }
                        autoComplete="off"
                        maxLength={160}
                        optional
                        value={purpose}
                        error={null}
                        onChange={setPurpose}
                        onSubmit={save}
                    />
                    <Button
                        variant={dirty ? 'primary' : 'secondary'}
                        className="justify-self-end"
                        pendingAnnouncement={copy.saveChanges}
                        onClick={save}
                    >
                        {copy.saveChanges}
                    </Button>
                </div>
            ) : (
                <DialogSubject className="mt-4">
                    <strong className={dialogSubjectName}>{space.name}</strong>
                    <p className={dialogDetail}>{copy.joinToChange}</p>
                </DialogSubject>
            )}
            <div className="mt-5 border-t border-rule pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex font-semibold">
                        <Access visibility={space.visibility} />
                    </span>
                    {(open ? space.can_keep : space.on_list) && (
                        <Button variant="secondary" size="sm" onClick={() => setReview(open ? 'close' : 'open')}>
                            {open ? copy.makeMembersOnly : fill(copy.openTo, values)}
                        </Button>
                    )}
                </div>
                {!space.can_keep && <p className="mt-2 text-[15px]">{copy.adminsKeep}</p>}
            </div>
            {space.can_keep && (
                <Button
                    variant="ghost"
                    className="mt-3 -ml-3 px-3 text-red hover:bg-blush"
                    onClick={() => setReview('delete')}
                >
                    <Icon name="trash" />
                    {copy.deleteSpace}
                </Button>
            )}
        </Dialog>
    );
}
