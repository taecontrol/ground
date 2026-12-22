import { router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Menu } from '@/components/ui/Menu';
import { Tabs } from '@/components/ui/Tabs';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import type { ShownSpace, SpaceTab } from '@/types';

interface Props {
    space: ShownSpace;
    selected: SpaceTab;
    onSelect: (tab: SpaceTab) => void;
}

export function SpaceTabs({ space, selected, onSelect }: Props) {
    const { copy } = useLocale();
    const [saving, setSaving] = useState<SpaceTab | null>(null);
    const [problem, setProblem] = useState<'initialViewFailed' | 'unconfirmed' | null>(null);
    const control = useRef<HTMLDivElement>(null);
    const confirmed = problem === 'unconfirmed' ? null : space.initial_view;
    const pinned = saving ?? confirmed;
    const status = pinned ? fill(copy.currentInitialView, { view: copy[pinned] }) : null;

    useEffect(() => {
        setProblem((previous) => (previous === 'unconfirmed' ? null : previous));
    }, [space]);

    async function save(close: () => void) {
        if (saving) return;
        setSaving(selected);
        setProblem(null);
        await send('put', `/spaces/${space.id}/initial-view`, { view: selected });
        router.clearHistory();
        if (!control.current) return;
        const fresh = await refresh<{ space: ShownSpace }>(['space']);
        if (!control.current) return;
        setSaving(null);
        if (fresh?.space?.initial_view === selected) close();
        else setProblem(fresh?.space ? 'initialViewFailed' : 'unconfirmed');
    }

    return (
        <div ref={control}>
            <Tabs<SpaceTab>
                segmented
                label={space.name}
                controls="space-view"
                tabs={[
                    { id: 'notes', label: copy.notes, icon: 'notes' },
                    { id: 'board', label: copy.board, icon: 'board' },
                    { id: 'list', label: copy.list, icon: 'list' },
                ]}
                selected={selected}
                onSelect={onSelect}
                pinned={pinned ? { id: pinned, label: copy.initialView } : undefined}
                action={
                    <Menu
                        id="initial-view"
                        key={selected}
                        segment
                        label={status ? copy.initialView + '. ' + status : copy.initialView}
                    >
                        {(_, close) => (
                            <>
                                {status && <p className="px-3 py-2 text-[14px] text-sub">{status}</p>}
                                {problem && (
                                    <p role="alert" className="px-3 pb-2 text-[14px] text-red">
                                        {copy[problem]}
                                    </p>
                                )}
                                {confirmed !== selected && (
                                    <Button
                                        variant="soft"
                                        className="min-h-10 justify-start gap-2 px-3 touch-target:my-0 touch-target:min-h-11"
                                        aria-busy={!!saving}
                                        aria-disabled={!!saving}
                                        onClick={() => save(close)}
                                    >
                                        <Icon name="pin" />
                                        {fill(copy.setInitialView, { view: copy[selected] })}
                                    </Button>
                                )}
                            </>
                        )}
                    </Menu>
                }
            />
        </div>
    );
}
