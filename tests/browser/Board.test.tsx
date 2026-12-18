import { App, http, router } from '@inertiajs/react';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { LocaleProvider } from '@/i18n/locale';
import Space from '@/pages/Space';

async function onBoard(check: (container: HTMLDivElement) => Promise<void>) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const person = { id: 1, name: 'Ana Sol', kind: 'person' };
    const space = {
        id: 'operations',
        name: 'Operations',
        visibility: 'open',
        on_list: true,
        people: [person],
        agents: [],
        states: [
            { id: 1, en: 'To do', es: 'Por hacer', finished: false },
            { id: 2, en: 'Doing', es: 'En curso', finished: false },
        ],
    };
    const note = {
        number: 12,
        title: 'Inventory',
        tags: [],
        by: { ...person, kind: 'person', client: 'web' },
        at: '2026-12-01T00:00:00Z',
        card: { version: 1, value: { state: 1, assignee: person, due: null, external_reference: null } },
        assignee_has_access: true,
    };
    const page = {
        component: 'Space',
        url: location.pathname + location.search,
        version: null,
        props: { errors: {}, person, space, notes: [note], panel: null, note: null },
        flash: {},
        rescuedProps: [],
        rememberedState: {},
    };
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <App initialPage={page} initialComponent={Space} resolveComponent={() => Space} />
                </LocaleProvider>,
            ),
        );
        await expect.poll(() => container.querySelector('#board')).toBeTruthy();
        flushSync(() => container.querySelector<HTMLButtonElement>('#board')!.click());
        await check(container);
    } finally {
        root.unmount();
        container.remove();
    }
}

test('swiping across board titles does not pick up work, and Back restores the board', async () => {
    await onBoard(async (container) => {
        for (const selector of ['article button span', 'section h2 span']) {
            const title = container.querySelector(selector)!;
            const before = container.innerText;
            const pointer = (type: string, clientX: number) =>
                act(() => {
                    const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX };
                    title.dispatchEvent(new PointerEvent(type, touch));
                });
            pointer('pointerdown', 200);
            pointer('pointermove', 100);
            expect.soft(container.innerText).toBe(before);
            pointer('pointercancel', 100);
        }
        const historyOpen = () => [...container.querySelectorAll('h2')].some((h) => h.textContent === 'Space history');
        for (const tab of ['board', 'notes', 'board']) {
            router.push({
                url: '?panel=history',
                preserveState: true,
                props: (props) => ({ ...props, panel: 'history' }),
            });
            await expect.poll(historyOpen).toBe(true);
            flushSync(() => container.querySelector<HTMLButtonElement>(`#${tab}`)!.click());
            history.back();
            await expect.poll(historyOpen).toBe(false);
            expect(container.querySelector('[role=tab][aria-selected=true]')?.id).toBe(tab);
        }
    });
});

test('the board shows moves before the server answers and restores the previous view on failure', async () => {
    await onBoard(async (container) => {
        const click = (selector: string) =>
            flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
        const position = () =>
            Array.from(container.querySelectorAll('section[data-column]'), (column) => [
                column.querySelector('h2 span')!.textContent,
                column.querySelector('article button span')?.textContent,
            ]);
        const before = position();
        const request = vi.spyOn(http.getClient(), 'request');
        try {
            for (const kind of ['card', 'column']) {
                const reply = Promise.withResolvers<never>();
                request.mockReturnValueOnce(reply.promise).mockRejectedValueOnce(new Error('Offline'));
                if (kind === 'card') {
                    click('article [data-move]');
                    click('dialog button:not([aria-label])');
                    expect(position()).toEqual([
                        ['To do', undefined],
                        ['Doing', 'Inventory'],
                    ]);
                } else {
                    click('section header button');
                    expect(container.querySelector('dialog')).toBeNull();
                    click('[aria-label="Move right"]');
                    expect(position()).toEqual([
                        ['Doing', undefined],
                        ['To do', 'Inventory'],
                    ]);
                }
                reply.reject(new Error('Offline'));
                await expect.poll(position).toEqual(before);
                expect(container.querySelector('[role=alert]')).toBeTruthy();
            }
        } finally {
            request.mockRestore();
        }
    });
});
