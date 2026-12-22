import { router } from '@inertiajs/react';
import { loadNoteReader } from '@/components/notes/reader';
import { send } from '@/lib/api';
import { loseScreen, screenFound } from '@/lib/lostVisit';
import { unasked } from '@/lib/overlay';
import { forget, forgetSeen, recall, remember } from '@/lib/seen';
import type { NoteRow, SharedProps, ShownSpace } from '@/types';

type Visit = Parameters<Parameters<typeof router.on<'before'>>[1]>[0]['detail']['visit'];
type Page = Parameters<Parameters<typeof router.on<'navigate'>>[1]>[0]['detail']['page'];

const SCREENS: [path: RegExp, component: string][] = [
    [/^\/$/, 'Home'],
    [/^\/work$/, 'Work'],
    [/^\/people$/, 'People'],
    [/^\/spaces\/mine$/, 'OwnSpaces'],
    [/^\/spaces(\/new)?$/, 'Spaces'],
    [/^\/spaces\/[0-9a-f-]{36}$/, 'Space'],
    [/^\/notes\/\d+$/, 'Space'],
    [/^\/account$/, 'Account'],
    [/^\/about$/, 'About'],
];
const SHARED = ['locale', 'community', 'person', 'app_url', 'waiting', 'spaces', 'errors'];
const SPACES_READIED = 8;

const loaded = new Set<string>();
let viewer: number | null = null;
let admin = false;
let version: string | null = null;
let refreshing = false;

const screenAt = (path: string) => SCREENS.find(([at]) => at.test(path))?.[1];

function isAdmin(props: SharedProps): boolean | undefined {
    const holders = [props, props.space, props.listing, props.standing] as ({ is_admin?: boolean } | undefined)[];

    return holders.find((holder) => holder?.is_admin !== undefined)?.is_admin;
}

function follow({ component, url, version: served, props }: Page) {
    const shown = props as unknown as SharedProps;
    const person = shown.person?.id ?? null;
    version = served;
    admin = isAdmin(shown) ?? admin;
    if (person !== viewer) {
        forgetSeen();
        viewer = person;
        if (person !== null) void getReady(person, shown.spaces ?? []);
    }
    const path = url.split(/[?#]/)[0];
    if (shown.provisional || person === null) return;
    if (component !== screenAt(path)) forget(path);
    else if (url === path) remember(path, { ...shown, creating: undefined });
}

async function loadScreens() {
    const components = [...new Set(SCREENS.map(([, component]) => component))];
    const loads = components.map(async (component) => {
        await router.resolveComponent(component);
        loaded.add(component);
    });
    await Promise.allSettled([...loads, loadNoteReader()]);
}

async function getReady(person: number, spaces: { id: string }[]) {
    await loadScreens();
    const readyList = async (path: string) => {
        if (recall(path) !== undefined) return;
        const reply = await send<{ person: number }>('get', path);
        if (reply.body?.person === person) keep(path, reply.body);
    };
    const readyPage = async (path: string) => {
        if (recall(path) !== undefined) return;
        const headers = { 'X-Inertia': 'true', 'X-Inertia-Version': version ?? '' };
        const reply = await send<Page>('get', path, undefined, headers);
        const page = reply.body;
        if ((page?.props?.person as SharedProps['person'])?.id !== person) return;
        if (page?.component === screenAt(path)) keep(path, page?.props);
    };
    const keep = (path: string, shown: unknown) => {
        if (viewer === person && recall(path) === undefined) remember(path, shown);
    };
    await Promise.all([readyList('/inbox'), readyList('/work/cards'), readyPage('/people')]);
    for (const space of spaces.slice(0, SPACES_READIED)) {
        if (viewer !== person) return;
        await readyPage(`/spaces/${space.id}`);
    }
}

function knownOf(path: string, current: SharedProps): Partial<SharedProps> {
    const shared = Object.fromEntries(SHARED.map((key) => [key, current[key]]));
    const seen = recall<SharedProps>(path);
    if (seen) return { ...seen, ...shared };
    const known = { ...shared, is_admin: admin };
    if (screenAt(path) === 'Spaces') return { ...known, view: path === '/spaces/new' ? 'new' : 'browse' };
    const space = current.space as ShownSpace | undefined;
    const within = { space, notes: current.notes, note: null, panel: null };
    if (path === `/spaces/${space?.id}`) return { ...known, ...within };
    const number = Number(/^\/notes\/(\d+)$/.exec(path)?.[1]);
    if (!number) return known;
    const row = (current.notes as NoteRow[] | undefined)?.find((note) => note.number === number);

    return { ...known, ...(row && within), opening: { number, title: row?.title } };
}

function open(visit: Visit, component: string) {
    const { pathname, hash } = visit.url;
    const shown = {
        url: pathname + hash,
        component,
        preserveState: visit.preserveState,
        preserveScroll: visit.preserveScroll,
        props: (current: object) => ({ ...knownOf(pathname, current as SharedProps), provisional: true }),
        onSuccess: refresh,
    };
    router.cancelAll({ async: false });
    if (visit.replace) router.replace(shown);
    else router.push(shown);
}

function reopen() {
    router.replace({
        preserveState: true,
        preserveScroll: true,
        props: (props) => ({ ...props, creating: undefined, provisional: true }),
        onSuccess: refresh,
    });
}

export function settleScreen() {
    router.cancelAll({ sync: false });
    router.replace({ preserveState: true, preserveScroll: true, props: (props) => ({ ...props, ...unasked }) });
}

function refresh() {
    let answered = false;
    let offline = false;
    refreshing = true;
    screenFound();
    router.visit(window.location.href, {
        async: true,
        replace: true,
        preserveState: true,
        preserveScroll: true,
        showProgress: false,
        onSuccess: () => {
            answered = true;
        },
        onHttpException: ({ status, headers }) => status < 500 && 'x-inertia' in headers,
        onNetworkError: () => {
            offline = true;
            return false;
        },
        onFinish: (visit) => {
            refreshing = false;
            if (!answered && !visit.cancelled) loseScreen(refresh, offline);
        },
    });
}

export function openScreensAtOnce() {
    router.on('navigate', ({ detail: { page, type } }) => {
        follow(page);
        const unsaved = page.props.creating && !page.props.note;
        if (type === 'history' && viewer !== null && SCREENS.some(([, name]) => name === page.component) && !unsaved)
            reopen();
    });
    router.on('success', ({ detail: { page } }) => {
        follow(page);
        if (!page.props.provisional) screenFound();
        else if (!refreshing) refresh();
    });
    router.on('location', ({ detail: { versionChange } }) => {
        if (versionChange && refreshing) window.location.reload();
    });
    router.on('before', ({ detail: { visit } }) => {
        const component = screenAt(visit.url.pathname);
        const wholePage = visit.method === 'get' && !visit.url.search && !visit.only.length && !visit.except.length;
        if (viewer === null || !component || !loaded.has(component) || !wholePage || visit.fresh) return;
        if (visit.async && !visit.prefetch) return;
        if (!visit.prefetch) open(visit, component);
        return false;
    });
}
