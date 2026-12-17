import { router, usePage } from '@inertiajs/react';
import { earlierPaths } from '@/lib/history';
import type { Browsing, SharedProps, SpacePanel } from '@/types';

const DIALOG = /^\/spaces(\/(new|unattended|deleted(\/[^/]+)?))?$/;
const SPACE = /^\/spaces\/([^/]+)/;

function replace(url: string): void {
    router.visit(url, { replace: true, preserveScroll: true, preserveState: true });
}

export function openOver(url: string): void {
    router.visit(url, { preserveScroll: true, preserveState: true });
}

export function showNow(url: string, known: Record<string, unknown>, confirm: string[], shown?: () => void): void {
    router.push({
        url,
        preserveScroll: true,
        preserveState: true,
        props: (props) => ({ ...props, ...known }),
        onSuccess: () => {
            shown?.();
            router.reload({ only: confirm, async: true });
        },
    });
}

const PANEL_PATHS: Record<SpacePanel, string> = {
    people: 'people',
    adding: 'people/new',
    history: 'history',
    settings: 'settings',
    opening: 'settings/open',
    closing: 'settings/members-only',
    deleting: 'settings/delete',
    leaving: 'leave',
};

export function openPanel(base: string, panel: SpacePanel): void {
    showNow(`${base}/${PANEL_PATHS[panel]}`, { panel }, ['space', 'panel']);
}

export function stepBack(...parents: [string, ...string[]]): void {
    if (parents.includes(earlierPaths()[0])) {
        window.history.back();
    } else {
        replace(parents[0]);
    }
}

export function closePanels(space: string): void {
    const paths = earlierPaths();
    const steps = paths.findIndex((path) => !path.startsWith(`${space}/`));
    if (paths[steps] === space) {
        window.history.go(-steps - 1);
    } else {
        replace(space);
    }
}

export function useCloseDialogs(): () => void {
    const readable = usePage<SharedProps & { browsing: Browsing }>().props.browsing.spaces;

    return () => {
        const paths = earlierPaths();
        const steps = paths.findIndex((path) => !DIALOG.test(path));
        const space = SPACE.exec(paths[steps] ?? '')?.[1];
        if (steps >= 0 && (!space || readable.some((found) => found.id === space))) {
            window.history.go(-steps - 1);
        } else {
            replace('/');
        }
    };
}
