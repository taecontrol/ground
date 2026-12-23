import '../../resources/css/app.css';
import { http, router } from '@inertiajs/react';
import { beforeAll, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { Directory } from '@/components/people/Directory';
import { NoteList } from '@/components/notes/NoteList';
import { PhoneTabs } from '@/components/PhoneTabs';
import { OwnSpaces } from '@/components/spaces/OwnSpaces';
import { Dialog } from '@/components/ui/Dialog';
import { useLostVisit } from '@/lib/lostVisit';
import type { NoteRow } from '@/types';
import { historyKey, render, renderPage } from './render';

const reachedInertia = vi.fn();

beforeAll(async () => {
    window.addEventListener('popstate', reachedInertia);
    await page.viewport(390, 720);
});

async function members(url = '/people') {
    reachedInertia.mockClear();
    window.history.pushState(window.history.state ?? {}, '', url);
    const { container, opened } = renderPage(
        <>
            <Directory
                viewer={1}
                community="Acme"
                listing={{
                    alone: false,
                    only_admin: true,
                    is_admin: true,
                    links: [],
                    former: [],
                    spaces: [],
                    agents: [],
                    people: [
                        { id: 1, name: 'Ana Morales', email: 'ana@acme.example', is_admin: true, is_you: true },
                        { id: 2, name: 'Li Wei', email: 'li@acme.example', is_admin: false, is_you: false },
                    ],
                }}
            />
            <PhoneTabs at="members" />
        </>,
        url,
        { spaces: [] },
    );
    await opened;
    const button = (text: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent?.includes(text))!;
    const listed = () => button('Li Wei').checkVisibility();
    async function openProfile() {
        button('Li Wei').click();
        await expect.poll(listed).toBe(false);
    }
    return { container, button, listed, openProfile };
}

test('going back closes a profile and what is open over it, and going forward opens it again', async () => {
    const { container, button, listed, openProfile } = await members();
    const list = historyKey();
    await openProfile();
    const profile = historyKey();
    expect(profile).not.toBe(list);
    expect(window.location.search).toBe('?member=2');
    button('Remove').click();
    await expect.poll(() => container.querySelector('dialog')).toBeTruthy();

    window.history.back();
    await expect.poll(listed).toBe(true);
    expect(historyKey()).toBe(list);
    await expect.poll(() => document.activeElement).toBe(button('Li Wei'));
    expect(container.querySelector('dialog')).toBeNull();

    window.history.forward();
    await expect.poll(listed).toBe(false);
    expect(historyKey()).toBe(profile);
    expect(window.location.search).toBe('?member=2');
    expect(reachedInertia).not.toHaveBeenCalled();
});

test('going back drops a visit that had not arrived', async () => {
    const { listed, openProfile } = await members();
    await openProfile();
    const { promise, resolve } = Promise.withResolvers<{ cancelled: boolean }>();
    const request = vi.spyOn(http.getClient(), 'request').mockReturnValue(new Promise(() => {}));
    onTestFinished(() => request.mockRestore());
    router.visit('/never-answers', { onFinish: (visit) => resolve({ cancelled: visit.cancelled }) });

    window.history.back();

    expect(await promise).toEqual({ cancelled: true });
    await expect.poll(listed).toBe(true);
});

test.each(['its own button', 'the tab of the place'])('closing a profile with %s takes back its step', async (way) => {
    const { container, button, listed, openProfile } = await members();
    await openProfile();
    if (way === 'its own button') button('Members').click();
    else container.querySelector<HTMLElement>('nav a[aria-current]')!.click();

    await expect.poll(listed).toBe(true);
    expect(window.location.search).toBe('');
    window.history.forward();
    await expect.poll(listed).toBe(false);
});

test('a profile opened from its address closes onto the list', async () => {
    const { button, listed } = await members('/people?member=1');
    expect(listed()).toBe(false);
    const entry = historyKey();
    button('Members').click();
    await expect.poll(listed).toBe(true);
    expect(window.location.pathname + window.location.search).toBe('/people');
    expect(historyKey()).toBe(entry);
});

const rows: NoteRow[] = Array.from({ length: 40 }, (_, index) => ({
    assignee_has_access: true,
    card: { version: 0, value: null },
    number: index + 1,
    title: `Note ${index + 1}`,
    tags: [],
    by: { name: 'Ana Morales', kind: 'person', client: 'web' },
    at: '2026-12-01T10:00:00Z',
    fresh: false,
    guide: false,
    files: 0,
}));

function notes(space: string) {
    return (
        <div key={space} className="flex h-[400px] flex-col">
            <NoteList space={space} rows={rows} active={null} split={false} notice={null} />
        </div>
    );
}

test('a list opens where the person left it until they return to their Spaces', async () => {
    const { container, show } = renderPage(notes('billing'), '/', { spaces: [] });
    const list = () => container.querySelector('ol')!;
    list().scrollTo(0, 300);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);

    show(notes('tech'));
    expect(list().scrollTop).toBe(0);
    show(notes('billing'));
    expect(list().scrollTop).toBe(300);

    show(<OwnSpaces />);
    show(notes('billing'));
    expect(list().scrollTop).toBe(0);
});

test('a long list of Spaces scrolls on its own and never moves the page', () => {
    const spaces = Array.from({ length: 30 }, (_, index) => ({
        id: `space-${index}`,
        name: `Space ${index + 1}`,
        purpose: null,
        visibility: 'open',
    }));
    const { container } = renderPage(
        <div className="flex h-[400px] flex-col">
            <OwnSpaces />
        </div>,
        '/spaces/mine',
        { spaces },
    );
    expect(container.querySelector('[data-keeps-place]')!.scrollHeight).toBeGreaterThan(1000);
    expect(document.documentElement.scrollHeight).toBe(window.innerHeight);
});

test('tapping the place you are in returns its list to the top', async () => {
    window.history.replaceState(null, '', '/work');
    onTestFinished(() => window.history.replaceState(null, '', '/'));
    const { container } = render(
        <>
            {notes('long')}
            <PhoneTabs at="work" />
        </>,
    );
    const list = container.querySelector('ol')!;
    list.scrollTo(0, 300);
    const tap = new MouseEvent('click', { bubbles: true, cancelable: true });
    container.querySelector('nav a[aria-current]')!.dispatchEvent(tap);
    expect(tap.defaultPrevented).toBe(true);
    await expect.poll(() => list.scrollTop).toBe(0);
});

test('a dialog follows the finger and closes only when it is pulled down far enough', async () => {
    const close = vi.fn();
    const { container } = render(
        <Dialog title="Create a Space" onClose={close}>
            <p>Name</p>
        </Dialog>,
    );
    const sheet = container.querySelector('dialog')!;
    const handle = sheet.firstElementChild as HTMLElement;
    handle.setPointerCapture = () => {};
    const pull = (type: string, clientY: number) =>
        handle.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY, pointerId: 1 }));
    const wait = () => new Promise((resolve) => window.setTimeout(resolve, 200));

    pull('pointerdown', 10);
    pull('pointermove', 60);
    expect(sheet.style.translate).toBe('0px 50px');
    await wait();
    pull('pointerup', 60);
    expect(sheet.style.translate).toBe('');
    expect(close).not.toHaveBeenCalled();

    pull('pointerdown', 10);
    await wait();
    pull('pointerup', 150);
    expect(close).toHaveBeenCalledOnce();
});

function Lost() {
    return useLostVisit() ? <p>Lost</p> : null;
}

function visit(prefetch: boolean) {
    document.dispatchEvent(
        new CustomEvent('inertia:before', { detail: { visit: { method: 'get', async: prefetch, prefetch } } }),
    );
    const failure = new CustomEvent('inertia:networkError', {
        cancelable: true,
        detail: { error: new Error('Offline') },
    });
    document.dispatchEvent(failure);
    return failure.defaultPrevented;
}

test('a tap that never reaches Ground says so until the connection returns', async () => {
    const { container } = render(<Lost />);
    expect(visit(true)).toBe(false);
    expect(container.textContent).toBe('');

    expect(visit(false)).toBe(true);
    await expect.poll(() => container.textContent).toBe('Lost');

    window.dispatchEvent(new Event('online'));
    await expect.poll(() => container.textContent).toBe('');
});
