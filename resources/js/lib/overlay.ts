import { router, usePage } from '@inertiajs/react';
import { earlierPaths } from '@/lib/history';
import { loseScreen, screenFound } from '@/lib/lostVisit';
import type { Browsing, SharedProps, SpacePanel } from '@/types';

const DIALOG = /^\/spaces(\/(new|unattended|deleted(\/[^/]+)?))?$/;
const SPACE = /^\/spaces\/(?!mine$)([^/]+)/;

function replace(url: string): void {
    router.visit(url, { replace: true, preserveScroll: true, preserveState: true });
}

export function openOver(url: string): void {
    router.visit(url, { preserveScroll: true, preserveState: true });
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
    trash: 'trash',
};

export const unasked = { creating: undefined, opening: undefined, provisional: undefined };

function loadSpace(): void {
    screenFound();
    router.reload({
        only: ['space', 'notes', 'panel'],
        async: true,
        onNetworkError: () => {
            loseScreen(loadSpace, true);
            return false;
        },
    });
}

export function showSpace(
    base: string,
    panel: SpacePanel | null,
    shown?: () => void,
    known: (props: Record<string, unknown>) => Record<string, unknown> = () => ({}),
): void {
    router.cancelAll({ async: false });
    router.push({
        url: panel ? `${base}/${PANEL_PATHS[panel]}` : base,
        preserveScroll: true,
        preserveState: true,
        props: (props) => ({ ...props, ...known(props), panel, note: null, ...unasked }),
        onSuccess: () => {
            shown?.();
            loadSpace();
        },
    });
}

export function stepBack(...parents: [string, ...string[]]): void {
    if (parents.includes(earlierPaths()[0])) {
        window.history.back();
    } else {
        replace(parents[0]);
    }
}

export function goBack(otherwise: () => void): void {
    if (earlierPaths().length > 0) {
        window.history.back();
    } else {
        otherwise();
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
    const readable = usePage<SharedProps & { browsing?: Browsing }>().props.browsing?.spaces;

    return () => {
        const paths = earlierPaths();
        const steps = paths.findIndex((path) => !DIALOG.test(path));
        const space = SPACE.exec(paths[steps] ?? '')?.[1];
        if (steps >= 0 && (!space || !readable || readable.some((found) => found.id === space))) {
            window.history.go(-steps - 1);
        } else {
            replace('/');
        }
    };
}
