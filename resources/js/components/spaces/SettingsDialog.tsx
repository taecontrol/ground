import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogSubject, dialogDetail, dialogSubjectName, useDialogFocus } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { land, problemOf, reread, send, type Problem, type Word } from '@/lib/api';
import { showSpace, stepBack } from '@/lib/overlay';
import type { ShownSpace, SpacePanel } from '@/types';
import { States } from './States';
import { Access } from './Access';

export type Review = 'open' | 'close' | 'delete';

const steps: Record<Review, SpacePanel> = { open: 'opening', close: 'closing', delete: 'deleting' };

interface Props {
    space: ShownSpace;
    review: Review | null;
    community: string;
    onClose: () => void;
}

export function SettingsDialog({ space, review, community, onClose }: Props) {
    const { copy } = useLocale();
    const [managing, setManaging] = useState(false);
    const [draft, setDraft] = useState<{ name: string; purpose: string } | null>(null);
    const name = draft?.name ?? space.name;
    const purpose = draft?.purpose ?? space.purpose ?? '';
    const [unnamed, setUnnamed] = useState(false);
    const [problem, setProblem] = useState<Problem | null>(null);
    const open = space.visibility === 'open';
    const base = `/spaces/${space.id}`;
    const dirty = name.trim() !== space.name || purpose.trim() !== (space.purpose ?? '');
    const values = { community, name: space.name };
    useDialogFocus(review ?? 'settings');

    const settings = `${base}/settings`;
    const alert = problem && (
        <Message problem className="mt-4">
            {copy[problem]}
        </Message>
    );
    const reviewing = (step: Review) => showSpace(base, steps[step]);
    const cancel = () => stepBack(settings);

    async function save() {
        if (!name.trim()) {
            setUnnamed(true);
            document.getElementById('space-name')?.focus();
            return;
        }
        const reply = await send('put', base, { name: name.trim(), purpose: purpose.trim() || null });
        router.clearHistory();
        const unsolved = problemOf(reply, await reread());
        setProblem(unsolved);
        if (!unsolved || unsolved === 'unanswered') {
            setDraft(null);
        }
        document.querySelector<HTMLElement>('dialog h2')?.focus({ preventScroll: true });
    }

    async function leaveWith(word: Word | null) {
        if (!(await land('/spaces', word))) {
            setProblem('unconfirmed');
        }
    }

    async function decide() {
        const reply =
            review === 'delete'
                ? await send<{ still_visible: boolean }>('delete', base)
                : await send<{ still_visible: boolean }>('put', `${base}/visibility`, {
                      visibility: review === 'open' ? 'open' : 'members_only',
                  });
        router.clearHistory();
        if (reply.ok && review === 'delete') {
            return leaveWith(null);
        }
        if (reply.ok && reply.body?.still_visible === false) {
            return leaveWith({ line: fill(copy.nowMembersOnly, values) });
        }
        if (reply.status === 0 && (review === 'delete' || !space.on_list)) {
            return leaveWith({ problem: 'unanswered' });
        }
        const unsolved = problemOf(reply, await reread());
        setProblem(unsolved);
        if (!unsolved) {
            cancel();
        }
    }

    if (managing && space.on_list)
        return (
            <Dialog title={copy.states} align="start" width="form" onBack={() => setManaging(false)} onClose={onClose}>
                <States space={space} />
            </Dialog>
        );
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
            <Dialog title={chosen.title} align="start" width="form" onBack={cancel} onClose={onClose}>
                {alert}
                <DialogSubject className="mt-4">
                    <strong className={dialogSubjectName}>{space.name}</strong>
                    {space.purpose && <p className={dialogDetail}>{space.purpose}</p>}
                </DialogSubject>
                <p className="mt-3 text-ink">{chosen.effect}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={cancel}>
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
            {alert}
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
                            setDraft({ name: value, purpose });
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
                        onChange={(value) => setDraft({ name, purpose: value })}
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
            {space.on_list && (
                <div className="mt-5 border-t border-rule pt-2">
                    <Button variant="plain" className="w-full justify-between px-1" onClick={() => setManaging(true)}>
                        {copy.states}
                        <Icon name="next" />
                    </Button>
                </div>
            )}
            <div className="mt-5 border-t border-rule pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex font-semibold">
                        <Access visibility={space.visibility} />
                    </span>
                    {(open ? space.can_keep : space.on_list) && (
                        <Button variant="secondary" size="sm" onClick={() => reviewing(open ? 'close' : 'open')}>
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
                    onClick={() => reviewing('delete')}
                >
                    <Icon name="trash" />
                    {copy.deleteSpace}
                </Button>
            )}
        </Dialog>
    );
}
