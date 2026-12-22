import '../../resources/css/app.css';
import { router } from '@inertiajs/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { Inside } from '@/layouts/Inside';
import { receiveLaunches } from '@/lib/launches';
import { renderPage } from './render';

const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});

beforeEach(() => visit.mockClear());

const media = window.matchMedia.bind(window);

function open(where: 'app' | 'browser', over?: 'a dialog') {
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
        const answer = media(query);
        return query.includes('display-mode')
            ? Object.defineProperty(answer, 'matches', { value: where === 'app' })
            : answer;
    });
    onTestFinished(() => spy.mockRestore());
    const { container } = renderPage(
        <Inside admin={false}>{over ? <dialog open>Create a Space</dialog> : <p>Notes</p>}</Inside>,
        '/',
        {
            community: 'Acme',
            person: { id: 1, name: 'Ana Morales' },
            spaces: [{ id: 'billing', name: 'Billing', visibility: 'open' }],
        },
    );
    return container;
}

function press(init: KeyboardEventInit) {
    const mac = /Mac/.test(navigator.platform);
    const event = new KeyboardEvent('keydown', {
        ctrlKey: !mac,
        metaKey: mac,
        bubbles: true,
        cancelable: true,
        ...init,
    });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
}

test('the installed app opens each place of the rail with its number', () => {
    const container = open('app');
    const numbers = [...container.querySelectorAll('aside a[aria-keyshortcuts]')].map((row) => [
        row.getAttribute('aria-keyshortcuts')!.at(-1)!,
        row.getAttribute('href')!,
    ]);
    expect(numbers.map(([, href]) => href)).toEqual(['/', '/work', '/people', '/spaces/billing']);
    for (const [number] of numbers) expect(press({ key: number })).toBe(true);
    expect(visit.mock.calls.map(([href]) => href)).toEqual(numbers.map(([, href]) => href));

    visit.mockClear();
    expect(press({ key: 'é', code: 'Digit2' })).toBe(true);
    expect(visit).toHaveBeenCalledWith('/work');
    expect(press({ key: '5' })).toBe(false);
    expect(press({ key: '2', altKey: true })).toBe(false);
});

test.each([
    ['browser', undefined],
    ['app', 'a dialog'],
] as const)('the keys do nothing in the %s with %s over it', (where, over) => {
    open(where, over);
    expect(press({ key: '2' })).toBe(false);
    expect(visit).not.toHaveBeenCalled();
});

test('a link that reaches the open app shows its page, and the icon only brings the app back', () => {
    const { launchQueue } = window as unknown as {
        launchQueue: { setConsumer(receive: (launch: { targetURL: string }) => void): void };
    };
    const consumer = vi.spyOn(launchQueue, 'setConsumer').mockImplementation(() => {});
    onTestFinished(() => consumer.mockRestore());
    receiveLaunches();
    const [[launch]] = consumer.mock.calls;

    launch({ targetURL: `${window.location.origin}/` });
    expect(visit).not.toHaveBeenCalled();
    launch({ targetURL: `${window.location.origin}/notes/12` });
    expect(visit).toHaveBeenCalledWith('/notes/12');
});
