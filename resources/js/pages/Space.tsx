import { Head, router, usePage } from '@inertiajs/react';
import { useLayoutEffect, useState } from 'react';
import { HistoryList } from '@/components/spaces/HistoryList';
import { PeoplePanel } from '@/components/spaces/PeoplePanel';
import { SettingsDialog } from '@/components/spaces/SettingsDialog';
import { SpaceHeader } from '@/components/spaces/SpaceHeader';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect, DialogSubject, dialogSubjectName } from '@/components/ui/Dialog';
import { PaneEmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Panel } from '@/components/ui/Panel';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { change, reread, send } from '@/lib/api';
import { closeOver, openOver, stepBack } from '@/lib/overlay';
import type { SharedProps, ShownSpace, SpacePanel, SpacePerson } from '@/types';

interface Props extends SharedProps {
    space: ShownSpace;
    panel: SpacePanel | null;
}

let shown: { space: string; panel: SpacePanel } | null = null;

function focusSoon(selector: string) {
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
}

export default function Space() {
    const { space, panel, community } = usePage<Props>().props;
    const { copy } = useLocale();
    const [problem, setProblem] = useState<'actionFailed' | 'unconfirmed' | null>(null);
    const [leaving, setLeaving] = useState(false);
    const [left, setLeft] = useState(false);
    const base = `/spaces/${space.id}`;
    const name = community ?? '';
    const alone = space.on_list && space.people.length === 1;
    const last = alone && space.visibility === 'members_only';
    const settings = panel === 'settings' && (space.on_list || space.can_keep);
    const docked = panel === 'people' || panel === 'adding' || panel === 'history' ? panel : null;

    useLayoutEffect(() => {
        if (!panel && shown?.space === space.id) {
            const opener = shown.panel === 'people' || shown.panel === 'adding' ? 'people' : 'menu';
            document.querySelector<HTMLElement>(`[data-opens=${opener}]`)?.focus({ preventScroll: true });
        }
        shown = panel ? { space: space.id, panel } : null;
    }, [panel, space.id]);

    async function act(method: 'post' | 'delete', url: string, data?: unknown): Promise<boolean> {
        const reply = await change(method, url, data);
        setProblem(!reply.fresh ? 'unconfirmed' : reply.ok ? null : 'actionFailed');

        return reply.ok && reply.fresh;
    }

    async function join() {
        if (await act('post', `${base}/membership`)) {
            setLeft(false);
            focusSoon('[data-slot=empty-title]');
        }
    }

    async function leave() {
        if (space.visibility === 'members_only') {
            setLeaving(true);
        } else if (await act('delete', `${base}/membership`)) {
            setLeft(true);
            focusSoon('[data-empty-action]');
        }
    }

    async function leaveForGood() {
        const reply = await send('delete', `${base}/membership`);
        router.clearHistory();
        if (reply.ok) {
            router.visit('/spaces', { replace: true });
        } else {
            const fresh = await reread();
            setProblem(fresh ? 'actionFailed' : 'unconfirmed');
            setLeaving(false);
        }
    }

    const adds = (person: SpacePerson) => act('post', `${base}/people`, { person: person.id });
    const removes = (person: SpacePerson) => act('delete', `${base}/people/${person.id}`);
    const close = () => closeOver(base);

    return (
        <Inside admin={space.is_admin} fills>
            <Head title={`${space.name} · Ground`} />
            <SpaceHeader
                space={space}
                panel={panel}
                last={last}
                onPeople={() => (docked === 'people' || docked === 'adding' ? close() : openOver(`${base}/people`))}
                onSettings={() => openOver(`${base}/settings`)}
                onHistory={() => openOver(`${base}/history`)}
                onJoin={join}
                onLeave={leave}
            />
            <div className="flex min-h-0 flex-1">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {problem && (
                        <Message problem className="mx-7 mt-4 flex-none max-md:mx-4">
                            {copy[problem]}
                        </Message>
                    )}
                    <PaneEmptyState
                        title={alone ? copy.onlyOneHere : copy.noNotes}
                        sheets={Math.max(1, space.people.length)}
                    >
                        {!space.on_list && (
                            <>
                                <p className={emptyStateText}>{left ? copy.leftSpace : copy.visitor}</p>
                                <Button
                                    variant="primary"
                                    className="mt-5"
                                    data-empty-action=""
                                    pendingAnnouncement={left ? copy.joinAgain : copy.joinSpace}
                                    onClick={join}
                                >
                                    <Icon name="add" />
                                    {left ? copy.joinAgain : copy.joinSpace}
                                </Button>
                            </>
                        )}
                        {alone && (
                            <Button variant="primary" className="mt-5" onClick={() => openOver(`${base}/people/new`)}>
                                <Icon name="addPerson" />
                                {copy.addPeople}
                            </Button>
                        )}
                    </PaneEmptyState>
                </div>
                {docked && (
                    <Panel
                        title={
                            docked === 'history'
                                ? copy.spaceHistory
                                : docked === 'adding'
                                  ? copy.addPeople
                                  : copy.spacePeople
                        }
                        context={space.name}
                        onBack={docked === 'adding' ? () => stepBack(`${base}/people`) : undefined}
                        onClose={close}
                    >
                        {docked === 'history' ? (
                            <HistoryList lines={space.history ?? []} community={name} />
                        ) : (
                            <PeoplePanel
                                key={docked}
                                space={space}
                                adding={docked === 'adding'}
                                last={last}
                                community={name}
                                onAdding={() => openOver(`${base}/people/new`)}
                                onAdd={adds}
                                onRemove={removes}
                                onJoin={join}
                                onLeave={leave}
                            />
                        )}
                    </Panel>
                )}
            </div>
            {settings && <SettingsDialog space={space} community={name} onClose={close} />}
            {leaving && (
                <Dialog
                    title={copy.leaveSpaceTitle}
                    icon="exit"
                    clearsClose
                    described
                    onClose={() => setLeaving(false)}
                >
                    <DialogSubject>
                        <strong className={dialogSubjectName}>{space.name}</strong>
                    </DialogSubject>
                    <DialogEffect>{copy.leaveSpaceEffect}</DialogEffect>
                    <Choices label={copy.leaveSpace} onConfirm={leaveForGood} onCancel={() => setLeaving(false)} />
                </Dialog>
            )}
        </Inside>
    );
}
