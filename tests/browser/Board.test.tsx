import { App, http, router } from '@inertiajs/react';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { en } from '@/i18n/en';
import type { Assignee, CardState, NoteRow } from '@/types';
import { render } from './render';
import Space from '@/pages/Space';

const person: Assignee = { id: 1, name: 'Ana Sol', kind: 'person' };
const states = [
    { id: 1, en: 'To do', es: 'Por hacer', finished: false },
    { id: 2, en: 'Doing', es: 'En curso', finished: false },
];
const note = {
    fresh: false,
    guide: false,
    files: 0,
    number: 12,
    title: 'Inventory',
    tags: [],
    by: { ...person, client: 'web' },
    at: '2026-12-01T00:00:00Z',
    card: {
        version: 1,
        value: {
            state: 1,
            assignee: { id: 2, name: 'Scout', kind: 'agent' },
            due: '2027-04-01',
            external_reference: null,
        },
    },
    assignee_has_access: false,
} satisfies NoteRow;
const plain = {
    ...note,
    number: 13,
    title: 'Stock policy',
    tags: ['policy'],
    card: { version: 2, value: null },
    assignee_has_access: true,
};

async function openSpace(tab: 'board' | 'list', notes: NoteRow[] = [note, plain], columns: CardState[] = states) {
    const space = {
        id: 'operations',
        name: 'Operations',
        visibility: 'open',
        on_list: true,
        people: [person],
        agents: [],
        states: columns,
    };
    const page = {
        component: 'Space',
        url: location.pathname + location.search,
        version: null,
        props: { errors: {}, person, space, notes, panel: null, note: null },
        flash: {},
        rescuedProps: [],
        rememberedState: {},
    };

    const { container } = render(<App initialPage={page} initialComponent={Space} resolveComponent={() => Space} />);
    await expect.poll(() => container.querySelector('#' + tab)).toBeTruthy();
    flushSync(() => container.querySelector<HTMLButtonElement>('#' + tab)!.click());
    return container;
}

test('the board and list keep the assignment when access ends and leave out former cards', async () => {
    const container = await openSpace('board');
    const check = (selector: string) => {
        const rows = container.querySelectorAll(selector);
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Scout Agent · No access');
        expect(rows[0].querySelector('time')?.textContent).toBe('1 Apr 2027');
    };
    check('[data-card]');
    flushSync(() => container.querySelector<HTMLButtonElement>('#list')!.click());
    check('[data-row]');
    expect(container.querySelector('select[aria-label="Assignee"] option[value="2"]')?.textContent).toBe(
        'Scout · Agent',
    );
    expect(container.querySelector('select[aria-label="Tag"] option[value="policy"]')).toBeNull();
    flushSync(() => container.querySelector<HTMLButtonElement>('#notes')!.click());
    expect(container.querySelector('[data-row="13"]')?.textContent).toContain('Stock policy');
});

test('list filters intersect by id and tag, even when two states have the same name', async () => {
    const states = [1, 2].map((id) => ({ id, en: 'Review', es: 'Revisión', finished: id === 2 }));

    const agent: Assignee = { id: 3, name: person.name, kind: 'agent' };
    const card = (number: number, state: number, assignee: Assignee, tag: string): NoteRow => ({
        ...note,
        number,
        title: 'Card ' + number,
        tags: [tag],
        assignee_has_access: true,
        card: { version: 1, value: { ...note.card.value, state, assignee, due: null } },
    });
    const container = await openSpace(
        'list',
        [
            card(14, 1, person, 'blue'),
            card(15, 2, person, 'blue'),
            card(16, 2, agent, 'blue'),
            card(17, 2, person, 'blueberry'),
        ],
        states,
    );
    const choose = (label: string, value: string) => {
        const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
        select.value = value;
        flushSync(() => select.dispatchEvent(new Event('change', { bubbles: true })));
    };
    const visible = () => [...container.querySelectorAll<HTMLElement>('[data-row]')].map((row) => row.dataset.row);
    expect(visible()).toEqual(['14', '15', '16', '17']);
    expect(container.querySelector('[data-row="16"]')?.textContent).toContain('Agent');
    expect(container.querySelector('[data-row="15"]')?.textContent).not.toContain('Agent');
    choose('State', '2');
    expect(visible()).toEqual(['15', '16', '17']);
    choose('Assignee', '1');
    expect(visible()).toEqual(['15', '17']);
    choose('Tag', 'blue');
    expect(visible()).toEqual(['15']);
});

test('swiping across board titles does not pick up work, and Back restores the board', async () => {
    const container = await openSpace('board');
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

test('the board shows moves before the server answers and restores the previous view on failure', async () => {
    const container = await openSpace('board');
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const position = () =>
        Array.from(container.querySelectorAll('section[data-column]'), (column) => [
            column.querySelector('h2 span')!.textContent,
            column.querySelector('article button span')?.textContent,
        ]);
    const before = position();
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Offline'));
    onTestFinished(() => request.mockRestore());
    for (const kind of ['card', 'column']) {
        const reply = Promise.withResolvers<never>();
        request.mockReturnValueOnce(reply.promise);
        if (kind === 'card') {
            click('article [data-move]');
            click('dialog button:not([aria-label])');
            expect(request.mock.lastCall?.[0]).toMatchObject({
                method: 'put',
                url: '/notes/12/card',
                data: { seen_card: 1, change: { kind: 'state', state: 2 } },
            });
            expect(position()).toEqual([
                ['To do', undefined],
                ['Doing', 'Inventory'],
            ]);
        } else {
            click('section header button');
            expect(container.querySelector('dialog')).toBeNull();
            click('[aria-label="Move right"]');
            expect(request.mock.lastCall?.[0]).toMatchObject({
                method: 'put',
                url: '/spaces/operations/columns',
                data: { seen: [1, 2], order: [2, 1] },
            });
            expect(position()).toEqual([
                ['Doing', undefined],
                ['To do', 'Inventory'],
            ]);
        }
        reply.reject(new Error('Offline'));
        await expect.poll(position).toEqual(before);
        expect(request.mock.lastCall?.[0].method).toBe('get');
        expect(container.querySelector('[role=alert]')?.textContent).toBe(en.unconfirmed);
    }
});
