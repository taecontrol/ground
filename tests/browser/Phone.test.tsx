import '../../resources/css/app.css';
import { flushSync } from 'react-dom';
import { beforeAll, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { Directory } from '@/components/people/Directory';
import { NoteList } from '@/components/notes/NoteList';
import { PhoneTabs } from '@/components/PhoneTabs';
import { OwnSpaces } from '@/components/spaces/OwnSpaces';
import { Dialog } from '@/components/ui/Dialog';
import { watchReturns } from '@/lib/closeRequest';
import { useLostVisit } from '@/lib/lostVisit';
import type { NoteRow } from '@/types';
import { render } from './render';

vi.mock('@inertiajs/react', async (original) => ({
    ...(await original<typeof import('@inertiajs/react')>()),
    usePage: () => ({ props: { spaces: [] } }),
}));

const reachedInertia = vi.fn();

beforeAll(async () => {
    watchReturns();
    window.addEventListener('popstate', reachedInertia);
    await page.viewport(390, 720);
});

function members() {
    const { container } = render(
        <Directory
            viewer={1}
            community="Acme"
            listing={{
                alone: false,
                only_admin: true,
                is_admin: false,
                links: [],
                former: [],
                spaces: [],
                agents: [],
                people: [
                    { id: 1, name: 'Ana Morales', email: 'ana@acme.example', is_admin: true, is_you: true },
                    { id: 2, name: 'Li Wei', email: 'li@acme.example', is_admin: false, is_you: false },
                ],
            }}
        />,
    );
    const button = (text: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent?.includes(text))!;
    return { button, listed: () => button('Li Wei').checkVisibility() };
}

test('going back closes a profile and stays on the page', async () => {
    reachedInertia.mockClear();
    const steps = window.history.length;
    const { button, listed } = members();
    flushSync(() => button('Li Wei').click());
    expect(listed()).toBe(false);
    expect(window.history.length).toBe(steps + 1);

    window.history.back();

    await expect.poll(listed).toBe(true);
    await expect.poll(() => document.activeElement).toBe(button('Li Wei'));
    expect(reachedInertia).not.toHaveBeenCalled();
});

test('closing a profile from the screen takes back the step it added', async () => {
    reachedInertia.mockClear();
    window.history.replaceState({ at: 'members' }, '');
    window.history.pushState({ at: 'members again' }, '');
    const { button, listed } = members();
    flushSync(() => button('Li Wei').click());
    const returned = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    flushSync(() => button('Members').click());
    await expect.poll(listed).toBe(true);
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    expect(reachedInertia).not.toHaveBeenCalled();

    window.history.back();

    await returned;
    expect(reachedInertia).toHaveBeenCalledOnce();
    expect(window.history.state).toEqual({ at: 'members' });
});

test('leaving for another page from an open profile keeps no step that shows the list again', () => {
    const { button } = members();
    flushSync(() => button('Li Wei').click());
    const visit = { method: 'get', async: false, prefetch: false, replace: false };
    document.dispatchEvent(new CustomEvent('inertia:before', { detail: { visit } }));
    expect(visit.replace).toBe(true);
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
    const { container, show } = render(notes('billing'));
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
