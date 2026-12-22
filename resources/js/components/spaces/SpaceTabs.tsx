import { router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { MenuChoice } from '@/components/ui/Menu';
import { Tabs } from '@/components/ui/Tabs';
import { useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import type { ShownSpace, SpaceTab } from '@/types';

const views = ['notes', 'board', 'list'] as const;

interface Props {
    space: ShownSpace;
    selected: SpaceTab;
    onSelect: (tab: SpaceTab) => void;
}

export function SpaceTabs({ space, selected, onSelect }: Props) {
    const { copy } = useLocale();
    return (
        <Tabs<SpaceTab>
            segmented
            label={space.name}
            controls="space-view"
            tabs={views.map((id) => ({ id, label: copy[id], icon: id }))}
            selected={selected}
            onSelect={onSelect}
        />
    );
}

export function InitialView({ space, close }: { space: ShownSpace; close: () => void }) {
    const { copy } = useLocale();
    const [saving, setSaving] = useState<SpaceTab | null>(null);
    const [problem, setProblem] = useState<'initialViewFailed' | 'unconfirmed' | null>(null);
    const control = useRef<HTMLDivElement>(null);
    const confirmed = problem === 'unconfirmed' ? null : space.initial_view;
    const current = saving ?? confirmed;

    useEffect(() => {
        setProblem((previous) => (previous === 'unconfirmed' ? null : previous));
    }, [space]);

    async function save(view: SpaceTab) {
        if (view === confirmed) {
            setProblem(null);
            close();
            return;
        }
        setSaving(view);
        setProblem(null);
        await send('put', `/spaces/${space.id}/initial-view`, { view });
        router.clearHistory();
        if (!control.current) return;
        const fresh = await refresh<{ space: ShownSpace }>(['space']);
        if (!control.current) return;
        setSaving(null);
        if (fresh?.space?.initial_view === view) close();
        else setProblem(fresh?.space ? 'initialViewFailed' : 'unconfirmed');
    }

    return (
        <div ref={control} role="group" aria-labelledby="initial-view" aria-busy={!!saving}>
            <div id="initial-view" className="px-[11px] pt-1.5 pb-1 text-[13px] font-semibold text-sub">
                {copy.initialView}
            </div>
            {views.map((view) => (
                <MenuChoice
                    key={view}
                    icon={view}
                    checked={view === current}
                    disabled={!!saving}
                    onClick={() => save(view)}
                >
                    {copy[view]}
                </MenuChoice>
            ))}
            {problem && (
                <p role="alert" className="px-[11px] py-1.5 text-[14px] leading-snug text-red">
                    {copy[problem]}
                </p>
            )}
        </div>
    );
}
