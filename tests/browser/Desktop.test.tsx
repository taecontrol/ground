import '../../resources/css/app.css';
import { router } from '@inertiajs/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { CreateDialog } from '@/components/spaces/CreateDialog';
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

test('holding the key shows each number in place of the icon, so the name stays readable', async () => {
    const container = open('app');
    const row = container.querySelector('aside a[href="/spaces/billing"]')!;
    const [name, number] = [row.lastElementChild!, row.querySelector('kbd')!].map((each) => {
        const range = document.createRange();
        range.selectNodeContents(each);
        return range.getBoundingClientRect();
    });
    expect(getComputedStyle(row.querySelector('kbd')!).opacity).toBe('0');
    press({ key: /Mac/.test(navigator.platform) ? 'Meta' : 'Control' });
    await expect.poll(() => getComputedStyle(row.querySelector('kbd')!).opacity).toBe('1');
    expect(number.right).toBeLessThanOrEqual(name.left);
});

function receiver() {
    const { launchQueue } = window as unknown as {
        launchQueue: { setConsumer(receive: (launch: { targetURL: string }) => void): void };
    };
    const consumer = vi.spyOn(launchQueue, 'setConsumer').mockImplementation(() => {});
    onTestFinished(() => consumer.mockRestore());
    receiveLaunches();
    return consumer.mock.calls[0][0];
}

test('a link that reaches the open app shows its page, and the icon only brings the app back', () => {
    const launch = receiver();

    launch({ targetURL: `${window.location.origin}/` });
    expect(visit).not.toHaveBeenCalled();
    launch({ targetURL: `${window.location.origin}/notes/12` });
    expect(visit.mock.lastCall?.[0]).toBe('/notes/12');
});

test('a link waits while the Space being created would be lost, on either step', async () => {
    const launch = receiver();
    const { show } = renderPage(<CreateDialog community="Acme" />, '/spaces/new', {
        browsing: { spaces: [] },
    });
    launch({ targetURL: `${window.location.origin}/notes/12` });
    expect(visit.mock.lastCall?.[0]).toBe('/notes/12');

    visit.mockClear();
    await page.getByLabelText('Name').fill('Member onboarding');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio').first().click();
    launch({ targetURL: `${window.location.origin}/notes/13` });
    expect(visit).not.toHaveBeenCalled();
    show(null);
    await expect.poll(() => visit.mock.calls.map(([href]) => href)).toEqual(['/notes/13']);
});

test('a link opens over a search, which keeps nothing the person wrote', async () => {
    const launch = receiver();
    const dialog = document.body.appendChild(document.createElement('dialog'));
    onTestFinished(() => dialog.remove());
    const field = dialog.appendChild(document.createElement('input'));
    field.setAttribute('role', 'combobox');
    dialog.showModal();
    await page.elementLocator(field).fill('quote');
    launch({ targetURL: `${window.location.origin}/notes/12` });
    expect(visit.mock.lastCall?.[0]).toBe('/notes/12');
});
