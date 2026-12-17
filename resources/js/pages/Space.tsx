import { Head, usePage } from '@inertiajs/react';
import { useLayoutEffect, useState } from 'react';
import { HistoryList } from '@/components/spaces/HistoryList';
import { PeoplePanel } from '@/components/spaces/PeoplePanel';
import { SettingsDialog, type Review } from '@/components/spaces/SettingsDialog';
import { SpaceHeader } from '@/components/spaces/SpaceHeader';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect, DialogSubject, dialogSubjectName } from '@/components/ui/Dialog';
import { PaneEmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { Panel } from '@/components/ui/Panel';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { change, changeAndLand, type Problem } from '@/lib/api';
import { closePanels, openOver, stepBack } from '@/lib/overlay';
import type { SharedProps, ShownSpace, SpacePanel, SpacePerson } from '@/types';

interface Props extends SharedProps {
    space: ShownSpace;
    panel: SpacePanel | null;
}

let shown: { space: string; panel: SpacePanel | null } | null = null;

function opener(panel: SpacePanel): HTMLElement | null {
    const people = panel === 'people' || panel === 'adding';

    return (
        (panel === 'adding' ? document.querySelector<HTMLElement>('[data-opens=adding]') : null) ??
        document.querySelector<HTMLElement>(people ? '[data-opens=people]' : '[data-opens=menu]')
    );
}

function focusSoon(selector: string) {
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
}

export default function Space() {
    const { space, panel, community } = usePage<Props>().props;
    const { copy } = useLocale();
    const [problem, setProblem] = useState<Problem | null>(null);
    const [left, setLeft] = useState(false);
    const base = `/spaces/${space.id}`;
    const name = community ?? '';
    const open = space.visibility === 'open';
    const alone = space.on_list && space.people.length === 1;
    const last = alone && !open;
    const leaving = panel === 'leaving' && space.on_list && !open && !last;
    const docked = panel === 'people' || panel === 'adding' || panel === 'history' ? panel : null;
    const settings =
        (panel === 'settings' || panel === 'opening' || panel === 'closing' || panel === 'deleting') &&
        (space.on_list || space.can_keep);
    const review: Review | null =
        panel === 'opening' && !open && space.on_list
            ? 'open'
            : panel === 'closing' && open && space.can_keep
              ? 'close'
              : panel === 'deleting' && space.can_keep
                ? 'delete'
                : null;
    const alert = problem && (
        <Message problem className="mb-3">
            {copy[problem]}
        </Message>
    );

    useLayoutEffect(() => {
        if (!panel && shown?.space === space.id && shown.panel) {
            opener(shown.panel)?.focus({ preventScroll: true });
        }
        shown = { space: space.id, panel };
    }, [panel, space.id]);

    async function act(method: 'post' | 'delete', url: string, data?: unknown): Promise<boolean> {
        const reply = await change(method, url, data);
        setProblem(reply.problem);

        return reply.ok && !reply.problem;
    }

    async function join() {
        if (await act('post', `${base}/membership`)) {
            setLeft(false);
            focusSoon('[data-slot=empty-title]');
        }
    }

    async function leave() {
        if (!open) {
            over(`${base}/leave`);
        } else if (await act('delete', `${base}/membership`)) {
            setLeft(true);
            focusSoon('[data-empty-action]');
        }
    }

    const leaveForGood = async () => setProblem(await changeAndLand('delete', `${base}/membership`, '/spaces', 'land'));

    const adds = (person: SpacePerson) => act('post', `${base}/people`, { person: person.id });
    const removes = (person: SpacePerson) => act('delete', `${base}/people/${person.id}`);
    const close = () => closePanels(base);
    const over = openOver;

    return (
        <Inside admin={space.is_admin} fills>
            <Head title={`${space.name} · Ground`} />
            <SpaceHeader
                space={space}
                panel={panel}
                last={last}
                onPeople={() => (docked === 'people' || docked === 'adding' ? close() : over(`${base}/people`))}
                onSettings={() => over(`${base}/settings`)}
                onHistory={() => over(`${base}/history`)}
                onJoin={join}
                onLeave={leave}
            />
            <div className="flex min-h-0 flex-1 max-md:min-h-80">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {!docked && !leaving && alert && <div className="mx-7 mt-4 flex-none max-md:mx-4">{alert}</div>}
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
                            <Button
                                variant="primary"
                                className="mt-5"
                                data-opens="adding"
                                onClick={() => over(`${base}/people/new`)}
                            >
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
                        {alert}
                        {docked === 'history' ? (
                            <HistoryList lines={space.history ?? []} community={name} />
                        ) : (
                            <PeoplePanel
                                key={docked}
                                space={space}
                                adding={docked === 'adding'}
                                last={last}
                                community={name}
                                onAdding={() => over(`${base}/people/new`)}
                                onAdd={adds}
                                onRemove={removes}
                                onJoin={join}
                                onLeave={leave}
                            />
                        )}
                    </Panel>
                )}
            </div>
            {settings && <SettingsDialog space={space} review={review} community={name} onClose={close} />}
            {leaving && (
                <Dialog
                    title={copy.leaveSpaceTitle}
                    icon="exit"
                    clearsClose
                    described
                    onClose={() => stepBack(base, `${base}/people`)}
                >
                    <DialogSubject>
                        <strong className={dialogSubjectName}>{space.name}</strong>
                    </DialogSubject>
                    <DialogEffect>{copy.leaveSpaceEffect}</DialogEffect>
                    {alert}
                    <Choices
                        label={copy.leaveSpace}
                        onConfirm={leaveForGood}
                        onCancel={() => stepBack(base, `${base}/people`)}
                    />
                </Dialog>
            )}
        </Inside>
    );
}
