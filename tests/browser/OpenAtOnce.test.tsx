import { App, http, router, usePage } from '@inertiajs/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test';
import { useLostVisit } from '@/lib/lostVisit';
import { openScreensAtOnce, settleScreen } from '@/lib/openAtOnce';
import type { SharedProps } from '@/types';
import { render } from './render';

type Served = { component?: string; status?: number; plain?: boolean; props?: Record<string, unknown> };
type Reply = { status: number; data: string; headers: Record<string, string> };

const request = vi.spyOn(http.getClient(), 'request');
let served: Record<string, Served | 'offline'>;
let held: { path: string; answer: () => void }[];
let slow: boolean;
let person = 0;

beforeAll(openScreensAtOnce);

beforeEach(() => {
    person += 1;
    served = {};
    held = [];
    slow = false;
    request.mockReset().mockImplementation(({ url, signal }) => {
        const { pathname } = new URL(url, window.location.origin);
        return new Promise<Reply>((resolve, reject) => {
            signal?.addEventListener('abort', () => reject(Object.assign(new Error(), { name: 'AbortError' })));
            const answer = () => {
                const found = served[pathname];
                if (found === undefined || found === 'offline') return reject(new TypeError('Failed to fetch'));
                const { status = 200, component = 'Error', props, plain } = found;
                const page = { ...blank, component, url: pathname, props: { ...shared(), ...props } };
                resolve({
                    status,
                    data: plain ? 'Bad gateway' : JSON.stringify(page),
                    headers: plain ? {} : { 'x-inertia': 'true' },
                });
            };
            if (slow) held.push({ path: pathname, answer });
            else answer();
        });
    });
});

const blank = { version: null, flash: {}, rescuedProps: [], rememberedState: {} };
const shared = () => ({ errors: {}, spaces: [], person: { id: person, name: 'Ana Morales' } });

function Screen() {
    const { component, url, props } = usePage<SharedProps & { text?: string }>();
    const lost = useLostVisit();

    return (
        <>
            <p data-waiting={props.provisional}>{`${component} ${url} ${props.text ?? 'blank'}`}</p>
            {lost && (
                <button type="button" onClick={lost.retry}>
                    {lost.offline ? 'Offline' : 'Failed'}
                </button>
            )}
        </>
    );
}

async function start() {
    served['/people'] = { component: 'People', props: { text: 'members' } };
    served['/work'] = { component: 'Work', props: { text: 'first cards' } };
    served['/about'] = { component: 'About', props: { text: 'about' } };
    const blankPage = { ...blank, component: 'SignIn', url: '/sign-in', props: { errors: {} } };
    const { container } = render(
        <App initialPage={blankPage} initialComponent={Screen} resolveComponent={() => Screen} />,
    );
    router.visit('/about', { fresh: true });
    await expect.poll(() => request.mock.calls.some(([{ url }]) => url === '/people')).toBe(true);
    const shown = () => container.querySelector('p')!.textContent;
    const waiting = () => container.querySelector('p')!.hasAttribute('data-waiting');
    const notice = () => container.querySelector('button');
    const answer = (path: string) =>
        held
            .splice(
                held.findIndex((each) => each.path === path),
                1,
            )[0]
            .answer();

    return { shown, waiting, notice, answer };
}

async function rememberWork() {
    const screen = await start();
    router.visit('/work');
    await expect.poll(screen.shown).toBe('Work /work first cards');
    router.visit('/people');
    await expect.poll(screen.shown).toBe('People /people members');

    return screen;
}

test('a screen seen before opens before the server answers and then shows the answer', async () => {
    const { shown, answer } = await rememberWork();
    slow = true;
    served['/work'] = { component: 'Work', props: { text: 'new cards' } };
    router.visit('/work');
    await expect.poll(shown).toBe('Work /work first cards');
    await expect.poll(() => held.length).toBe(1);
    answer('/work');
    await expect.poll(shown).toBe('Work /work new cards');
});

test('a card opened before the answer stays open when it arrives', async () => {
    const { shown, answer } = await rememberWork();
    slow = true;
    router.visit('/work');
    await expect.poll(() => held.length).toBe(1);
    router.push({ url: '/work?card=4', preserveState: true, preserveScroll: true });
    await expect.poll(shown).toBe('Work /work?card=4 first cards');
    served['/work'] = { component: 'Work', props: { text: 'new cards' } };
    answer('/work');
    await expect.poll(shown).toBe('Work /work?card=4 new cards');
});

test('without a connection the remembered screen stays, says so, and retries', async () => {
    const { shown, notice } = await rememberWork();
    served['/work'] = 'offline';
    router.visit('/work');
    await expect.poll(() => notice()?.textContent).toBe('Offline');
    expect(shown()).toBe('Work /work first cards');
    served['/work'] = { component: 'Work', props: { text: 'new cards' } };
    notice()!.click();
    await expect.poll(shown).toBe('Work /work new cards');
    expect(notice()).toBeNull();
});

test.each([
    ['a failed server page', { status: 503 }],
    ['an answer that is not from Ground', { status: 502, plain: true }],
])('%s keeps the remembered screen and offers to retry', async (_, failure) => {
    const { shown, notice } = await rememberWork();
    served['/work'] = failure;
    router.visit('/work');
    await expect.poll(() => notice()?.textContent).toBe('Failed');
    expect(shown()).toBe('Work /work first cards');
    expect(document.querySelector('iframe')).toBeNull();
});

test('a screen the person can no longer reach is replaced and forgotten', async () => {
    const { shown } = await rememberWork();
    served['/work'] = { status: 404, props: { text: 'not found' } };
    router.visit('/work');
    await expect.poll(shown).toBe('Error /work not found');
    router.visit('/people');
    await expect.poll(shown).toBe('People /people members');
    slow = true;
    router.visit('/work');
    await expect.poll(shown).toBe('Work /work blank');
});

test('going back shows the screen at once and asks the server for it again', async () => {
    const { shown, waiting, answer } = await rememberWork();
    slow = true;
    served['/work'] = { status: 404, props: { text: 'not found' } };
    window.history.back();
    await expect.poll(shown).toBe('Work /work first cards');
    await expect.poll(waiting).toBe(true);
    await expect.poll(() => held.length).toBe(1);
    answer('/work');
    await expect.poll(shown).toBe('Error /work not found');
});

test('a note created here opens later as any other note', async () => {
    const { shown } = await rememberWork();
    const note = { number: 7 };
    router.push({
        url: '/notes/7',
        component: 'Space',
        props: { ...shared(), text: 'draft', note, creating: 'draft' },
    });
    await expect.poll(shown).toBe('Space /notes/7 draft');
    served['/notes/7'] = { component: 'Space', props: { text: 'saved', note } };
    router.visit('/people');
    await expect.poll(shown).toBe('People /people members');
    window.history.back();
    await expect.poll(shown).toBe('Space /notes/7 saved');
});

test('what the person does while a screen waits is not undone by the older answer', async () => {
    const { shown, waiting } = await rememberWork();
    slow = true;
    router.visit('/work');
    await expect.poll(() => held.length).toBe(1);
    settleScreen();
    await expect.poll(waiting).toBe(false);
    served['/work'] = { component: 'Work', props: { text: 'older cards' } };
    held[0].answer();
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    expect(shown()).toBe('Work /work first cards');
});

test('going back to a screen with a card open asks for it again too', async () => {
    const { shown } = await rememberWork();
    router.visit('/work');
    await expect.poll(shown).toBe('Work /work first cards');
    router.push({ url: '/work?card=4', preserveState: true });
    await expect.poll(shown).toBe('Work /work?card=4 first cards');
    router.visit('/people');
    await expect.poll(shown).toBe('People /people members');
    served['/work'] = { status: 404, props: { text: 'not found' } };
    window.history.back();
    await expect.poll(shown).toBe('Error /work not found');
});

test('going back to a new note that is not saved yet leaves it open', async () => {
    const { shown } = await rememberWork();
    router.push({ url: '/work?new', props: (props) => ({ ...props, text: 'draft', creating: 'draft' }) });
    await expect.poll(shown).toContain('draft');
    router.visit('/people');
    await expect.poll(shown).toBe('People /people members');
    const asked = request.mock.calls.length;
    window.history.back();
    await expect.poll(shown).toContain('draft');
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    expect(request.mock.calls.length).toBe(asked);
});

test('another person never sees what the previous one had open', async () => {
    const { shown } = await rememberWork();
    person += 1;
    router.visit('/people', { fresh: true });
    await expect.poll(() => request.mock.calls.filter(([{ url }]) => url === '/work/cards').length).toBe(2);
    slow = true;
    router.visit('/work');
    await expect.poll(shown).toBe('Work /work blank');
});
