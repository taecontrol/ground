import { App, http, router } from '@inertiajs/react';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { en } from '@/i18n/en';
import type { Assignee, CardState, NoteRow, ShownSpace } from '@/types';
import { enter, historyKey, render } from './render';
import Space from '@/pages/Space';
import '../../resources/css/app.css';

const person: Assignee = { id: 1, name: 'Ana Sol', kind: 'person' };
const states = [
    { id: 1, en: 'To do', es: 'Por hacer', category: 'pending' as const },
    { id: 2, en: 'Doing', es: 'En curso', category: 'in_progress' as const },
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

async function openSpace(
    tab: 'board' | 'list' | null,
    notes: NoteRow[] = [note, plain],
    columns: CardState[] = states,
    initial = 'notes',
) {
    const space = {
        id: 'operations',
        initial_view: initial,
        name: 'Operations',
        visibility: 'open',
        on_list: true,
        people: [person],
        assignees: [person, { id: 3, name: 'Atlas', kind: 'agent' }],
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
    await new Promise<void>((resolve) => {
        router.replace({ url: page.url, preserveState: true, props: page.props, onFinish: () => resolve() });
    });
    if (!tab) return container;
    await expect.poll(() => container.querySelector('#' + tab)).toBeTruthy();
    flushSync(() => container.querySelector<HTMLButtonElement>('#' + tab)!.click());
    return container;
}

test('the board and list keep the assignment when access ends and leave out former cards', async () => {
    const container = await openSpace('board');
    const check = (selector: string) => {
        const rows = container.querySelectorAll(selector);
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('#12 Inventory');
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
    expect(container.querySelector('[data-row="13"]')?.textContent).toContain('#13 Stock policy');
});

test('list filters intersect by id and tag, even when two states have the same name', async () => {
    const states = [1, 2].map<CardState>((id) => ({
        id,
        en: 'Review',
        es: 'Revisión',
        category: id === 2 ? 'finished' : 'pending',
    }));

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

test('a card being written survives leaving the Space and coming back', async () => {
    const container = await openSpace('board');
    const add = () => container.querySelector<HTMLButtonElement>('[data-column="1"] [data-add]')!;
    const field = () =>
        container.querySelector<HTMLInputElement>('[data-column="1"] article textarea, [data-column="1"] input');
    flushSync(() => add().click());
    await expect.poll(field).toBeTruthy();
    enter(field()!, 'Count the paper');

    const written = field();
    await new Promise<void>((resolve) => router.push({ url: '/notes/12', onFinish: () => resolve() }));

    expect(field()).not.toBe(written);
    expect(field()?.value).toBe('Count the paper');

    container.remove();
    const again = await openSpace('board');
    const kept = again.querySelector<HTMLInputElement>('[data-column="1"] input')!;
    expect(kept.value).toBe('Count the paper');
    flushSync(() => kept.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await expect.poll(() => again.querySelector('[data-column="1"] input')).toBeNull();
});

test('the key for a new note also works on a note that was just created', async () => {
    const media = window.matchMedia.bind(window);
    const app = vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
        const answer = media(query);
        return query.includes('display-mode') ? Object.defineProperty(answer, 'matches', { value: true }) : answer;
    });
    onTestFinished(() => app.mockRestore());
    await openSpace('board');
    await new Promise<void>((resolve) =>
        router.push({
            url: '/notes/14',
            preserveState: true,
            props: (props) => ({ ...props, creating: 'first' }),
            onFinish: () => resolve(),
        }),
    );
    const mac = /Mac/.test(navigator.platform);
    const press = new KeyboardEvent('keydown', { key: 'n', ctrlKey: !mac, metaKey: mac, cancelable: true });
    document.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await expect.poll(() => window.location.search).toBe('?new');
});

test('a card that finishes saving in one Space leaves the card being written in another', async () => {
    const container = await openSpace('board');
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const title = () => container.querySelector<HTMLInputElement>('input[aria-label="Card title"]')!;
    const answer = Promise.withResolvers<{ status: number; data: string; headers: Record<string, string> }>();
    const request = vi.spyOn(http.getClient(), 'request').mockReturnValue(answer.promise);
    onTestFinished(() => request.mockRestore());
    click('[aria-label="New card in To do"]');
    enter(title(), 'Order labels');
    click('form button[type="submit"]');

    await new Promise<void>((resolve) =>
        router.push({
            url: '/spaces/buying',
            props: (props) => ({ ...props, space: { ...(props.space as ShownSpace), id: 'buying' }, notes: [plain] }),
            onFinish: () => resolve(),
        }),
    );
    click('#board');
    click('[aria-label="New card in To do"]');
    enter(title(), 'Confirm freight cost');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    answer.resolve({ status: 201, data: '{"number":14}', headers: {} });
    await new Promise((resolve) => setTimeout(resolve, 200));

    await vi.advanceTimersByTimeAsync(5000);
    expect(request.mock.calls.map(([config]) => config.method)).toEqual(['post']);
    expect(title()?.value).toBe('Confirm freight cost');
    flushSync(() => title().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
});

test('a new note adds a step, so going back shows the Space', async () => {
    window.history.pushState(window.history.state, '', '/spaces/operations');
    const container = await openSpace('board');
    const space = window.location.href;
    const entry = historyKey();
    flushSync(() => container.querySelector<HTMLButtonElement>('[data-new]')!.click());
    await expect.poll(() => container.querySelector('#board')).toBeNull();
    expect(historyKey()).not.toBe(entry);

    window.history.back();

    await expect.poll(() => container.querySelector('#board')).toBeTruthy();
    expect(historyKey()).toBe(entry);
    expect(window.location.href).toBe(space);
});

test('a new card above the viewport keeps the card being read in place', async () => {
    const notes = Array.from({ length: 25 }, (_, i) => ({ ...note, number: 36 - i }));
    const container = await openSpace('board', notes);
    container.id = 'app';
    const card = container.querySelector('[data-card="20"]')!;
    card.scrollIntoView({ block: 'center' });
    const top = card.getBoundingClientRect().top;
    router.replace({
        preserveState: true,
        props: (props) => ({ ...props, notes: [{ ...note, number: 37 }, ...notes] }),
    });
    await expect.poll(() => container.querySelector('[data-card="37"]')).toBeTruthy();
    expect(card.getBoundingClientRect().top).toBe(top);
});

function touchCard(container: HTMLElement, selector = 'section [data-card="12"] button span') {
    const card = container.querySelector(selector)!;
    const { right, top } = card.getBoundingClientRect();
    return (type: string, x = right - 12, y = top + 8) => {
        const point = new Touch({ identifier: 1, target: card, clientX: x, clientY: y });
        const event = new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' || type === 'touchcancel' ? [] : [point],
            changedTouches: [point],
        });
        flushSync(() => card.dispatchEvent(event));
        return event.defaultPrevented;
    };
}

test('a swipe allows scrolling, but holding a card takes over the gesture until drop or cancellation', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const above = Array.from({ length: 16 }, (_, i) => ({ ...note, number: 28 - i }));
    const container = await openSpace('board', [...above, note]);
    container.id = 'app';
    const request = vi.spyOn(http.getClient(), 'request').mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({
            states,
            current: { version: 2, value: { ...note.card.value, state: 2 } },
            superseded: false,
            conflict: null,
        }),
    } as never);
    onTestFinished(() => request.mockRestore());
    const board = container.querySelector('[data-column="1"]')!.parentElement!.parentElement!;
    const list = container.querySelector('[data-column="1"] [data-cards]')!;
    list.scrollTop = list.scrollHeight;
    const bottom = list.scrollTop;
    expect(bottom).toBeGreaterThan(0);
    expect(board.scrollHeight).toBe(board.clientHeight);
    const touch = touchCard(container);
    const destination = container.querySelector('[data-column="2"]')!.getBoundingClientRect().left + 12;
    const lifted = () => container.querySelector('[inert]:not([hidden]) article');
    touch('touchstart');
    expect(touch('touchmove', destination)).toBe(false);
    touch('touchend', destination);
    touch('touchstart');
    await expect.poll(lifted).toBeTruthy();
    expect(touch('touchmove', destination)).toBe(true);
    touch('touchcancel');
    expect(lifted()).toBeNull();
    expect(list.scrollTop).toBe(bottom);
    expect(request).not.toHaveBeenCalled();
    touch('touchstart');
    await expect.poll(lifted).toBeTruthy();
    expect(touch('touchmove', destination)).toBe(true);
    touch('touchend', destination);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.lastCall?.[0]).toMatchObject({
        method: 'put',
        url: '/notes/12/card',
        data: { seen_card: 1, change: { kind: 'state', state: 2 } },
    });
    await expect.poll(() => document.activeElement).toBe(container.querySelector('[data-column="2"] [data-move]'));
    await Promise.all(board.getAnimations({ subtree: true }).map((animation) => animation.finished));
    await expect
        .poll(() => container.querySelector('[data-column="2"]')!.getBoundingClientRect().right)
        .toBeLessThan(391);
    const landed = container.querySelector('[data-column="2"] article')!.getBoundingClientRect();
    expect(landed.bottom).toBeGreaterThan(board.getBoundingClientRect().top);
    expect(landed.top).toBeLessThan(board.getBoundingClientRect().bottom);
});

test('holding a column title turns the board one column at a time and drops the column where it stops', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const third = { id: 4, en: 'In review', es: 'En revisión', category: 'in_progress' as const };
    const container = await openSpace('board', [note], [...states, third]);
    container.id = 'app';
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Offline'));
    onTestFinished(() => request.mockRestore());
    const order = () =>
        Array.from(container.querySelectorAll('[data-column]:not([inert] *)'), (column) =>
            column.getAttribute('data-column'),
        );
    const touch = touchCard(container, '[data-column="1"] h2 span');
    touch('touchstart', 100);
    await expect.poll(() => container.querySelector('[inert]:not([hidden]) section')).toBeTruthy();
    touch('touchmove', 200);
    expect(order()).toEqual(['2', '1', '4']);
    touch('touchend', 200);
    expect(request.mock.lastCall?.[0]).toMatchObject({
        method: 'put',
        url: '/spaces/operations/columns',
        data: { seen: [1, 2, 4], order: [2, 1, 4] },
    });
});

test('a column cut by the edge keeps what is held in place and still receives a card', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const second = { ...note, number: 14, card: { ...note.card, value: { ...note.card.value, state: 2 } } };
    const container = await openSpace('board', [note, second], [...states, { ...states[1], id: 4 }]);
    container.id = 'app';
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Offline'));
    onTestFinished(() => request.mockRestore());
    const lifted = () => container.querySelector('[inert]:not([hidden]) :is(article, section)');
    for (const width of [390, 640]) {
        await page.viewport(width, 844);
        container.querySelector('[data-column="1"]')!.parentElement!.parentElement!.scrollLeft = 0;
        for (const title of ['section [data-card="14"] button span', '[data-column="2"] h2 span']) {
            const touch = touchCard(container, title);
            const x = container.querySelector('[data-column="2"]')!.getBoundingClientRect().left + 20;
            touch('touchstart', x);
            await expect.poll(lifted).toBeTruthy();
            touch('touchend', x);
            expect(lifted()).toBeNull();
            expect(request).not.toHaveBeenCalled();
        }
    }
    const touch = touchCard(container);
    const { left, width } = container.querySelector('[data-column="2"]')!.getBoundingClientRect();
    touch('touchstart', 100);
    await expect.poll(lifted).toBeTruthy();
    touch('touchmove', left + width / 2);
    touch('touchend', left + width / 2);
    expect(request.mock.lastCall?.[0]).toMatchObject({
        url: '/notes/12/card',
        data: { change: { kind: 'state', state: 2 } },
    });
});

test('a refresh that moves a held card releases the board for the next gesture', async () => {
    const container = await openSpace('board');
    const lifted = () => container.querySelector('[inert]:not([hidden]) article');
    touchCard(container)('touchstart');
    await expect.poll(lifted).toBeTruthy();
    const moved = { ...note, card: { version: 2, value: { ...note.card.value, state: 2 } } };
    router.replace({ preserveState: true, props: (props) => ({ ...props, notes: [moved] }) });
    await expect.poll(lifted).toBeNull();
    expect(container.querySelector('[data-column="2"] [data-card="12"]')).toBeTruthy();
    const touch = touchCard(container);
    touch('touchstart');
    await expect.poll(lifted).toBeTruthy();
    touch('touchcancel');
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
                ['Doing', '#12 Inventory'],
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
                ['To do', '#12 Inventory'],
            ]);
        }
        reply.reject(new Error('Offline'));
        await expect.poll(position).toEqual(before);
        expect(request.mock.lastCall?.[0].method).toBe('get');
        expect(container.querySelector('[role=alert]')?.textContent).toBe(en.unconfirmed);
    }
});

test('a board draft moves between columns and retries an unanswered create with the same identity', async () => {
    const container = await openSpace('board');
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const title = () => container.querySelector<HTMLInputElement>('input[aria-label="Card title"]')!;
    const request = vi.spyOn(http.getClient(), 'request');
    try {
        click('[aria-label="New card in To do"]');
        expect(document.activeElement).toBe(title());
        click('form button[type="submit"]');
        expect(title().getAttribute('aria-invalid')).toBe('true');
        flushSync(() => title().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('New card in To do');
        expect(request).not.toHaveBeenCalled();
        click('[aria-label="New card in To do"]');
        flushSync(() => {
            title().setRangeText('Restock\tlabels');
            title().dispatchEvent(new Event('input', { bubbles: true }));
        });
        click('[aria-label="New card in Doing"]');
        expect(title().value).toBe('Restock labels');
        const pending = Promise.withResolvers<never>();
        request.mockReturnValueOnce(pending.promise).mockRejectedValue(new Error('Offline'));
        click('form button[type="submit"]');
        expect(container.querySelector('[data-column="2"] article')?.textContent).toContain('Restock labels');
        pending.reject(new Error('Offline'));
        await expect.poll(() => title()?.value).toBe('Restock labels');
        expect(container.querySelector('[role=alert]')).toBeTruthy();
        const creates = () => request.mock.calls.filter(([config]) => config.method === 'post');
        const original = creates()[0][0].data;
        expect(original).toMatchObject({ title: 'Restock labels', card: { state: 2, assignee: 1, due: null } });
        const attempts = creates().length;
        click('form button[type="submit"]');
        await expect.poll(() => creates().length).toBeGreaterThan(attempts);
        await expect.poll(() => title()?.value).toBe('Restock labels');
        for (const [config] of creates()) expect(config.data).toEqual(original);
        flushSync(() => title().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    } finally {
        request.mockRestore();
    }
});

test('a board draft flags the assignee inline if they lose access before submission', async () => {
    const container = await openSpace('board');
    flushSync(() => container.querySelector<HTMLButtonElement>('[aria-label="New card in To do"]')!.click());
    const field = container.querySelector<HTMLSelectElement>('form select')!;
    flushSync(() => {
        field.value = '3';
        field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    router.push({
        url: location.pathname,
        preserveState: true,
        props: (props) => ({ ...props, space: { ...(props.space as ShownSpace), assignees: [props.person] } }),
    });
    await expect.poll(() => field.value).toBe('');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('form [role=alert]')?.textContent).toBe('Choose someone to continue.');
    flushSync(() => {
        field.value = '1';
        field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('form [role=alert]')).toBeNull();
});

test('move destinations stay in a vertical list even when both fit side by side', async () => {
    const container = await openSpace(
        'board',
        [note],
        [...states, { id: 3, en: 'Done', es: 'Terminada', category: 'finished' }],
    );
    flushSync(() => container.querySelector<HTMLButtonElement>('[data-move]')!.click());
    const [doing, done] = container.querySelectorAll('dialog button:not([aria-label])');
    expect(done.getBoundingClientRect().top).toBeGreaterThanOrEqual(doing.getBoundingClientRect().bottom);
});

test('the board announces each category and collapses every finished column independently', async () => {
    const columns: CardState[] = [
        { id: 1, en: 'Review', es: 'Revisión', category: 'in_progress' },
        { id: 2, en: 'Canceled', es: 'Cancelada', category: 'finished' },
        { id: 4, en: 'Published', es: 'Publicada', category: 'finished' },
    ];
    const rows = columns.map(({ id }) => ({
        ...note,
        number: id,
        card: { ...note.card, value: { ...note.card.value, state: id } },
    }));
    const container = await openSpace('board', rows, columns);
    expect(container.querySelectorAll('[data-card]')).toHaveLength(1);
    expect(container.querySelector('[data-card="1"]')).toBeTruthy();
    expect(container.querySelector('[data-column="1"] h2 [aria-label="In progress"]')).toBeTruthy();
    expect(container.querySelectorAll('h2 [aria-label="Finished"]')).toHaveLength(2);
    flushSync(() => container.querySelector<HTMLButtonElement>('[data-column="2"] > button[aria-expanded]')!.click());
    expect(container.querySelector('[data-card="2"]')).toBeTruthy();
    expect(container.querySelector('[data-card="4"]')).toBeNull();
});

test('successful board card and column moves update in place without a full reload', async () => {
    const container = await openSpace('board');
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const position = () =>
        Array.from(container.querySelectorAll('section[data-column]'), (column) => [
            column.querySelector('h2 span')!.textContent,
            column.querySelector('article button span')?.textContent,
        ]);
    const request = vi.spyOn(http.getClient(), 'request');
    onTestFinished(() => request.mockRestore());

    const renamed = [states[0], { ...states[1], en: 'Active' }];
    request.mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({
            states: renamed,
            current: { version: 2, value: { ...note.card.value, state: 2 } },
            superseded: false,
            conflict: null,
        }),
    } as never);
    click('article [data-move]');
    click('dialog button:not([aria-label])');
    await expect.poll(position).toEqual([
        ['To do', undefined],
        ['Active', '#12 Inventory'],
    ]);
    await expect.poll(() => container.querySelector('[aria-busy="true"]')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(container.querySelector('[data-column="2"] [data-move]'));
    expect(request.mock.calls.filter(([config]) => config.method === 'get')).toHaveLength(0);

    request.mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({
            states: renamed,
            current: { version: 3, value: { ...note.card.value, state: 1 } },
            superseded: false,
            conflict: null,
        }),
    } as never);
    click('article [data-move]');
    click('dialog button:not([aria-label])');
    await expect.poll(position).toEqual([
        ['To do', '#12 Inventory'],
        ['Active', undefined],
    ]);
    await expect.poll(() => container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(request.mock.lastCall?.[0]).toMatchObject({
        method: 'put',
        url: '/notes/12/card',
        data: { seen_card: 2, change: { kind: 'state', state: 1 } },
    });

    request.mockResolvedValueOnce({
        status: 204,
        headers: {},
        data: '',
    } as never);
    click('section header button');
    click('[aria-label="Move right"]');
    await expect.poll(position).toEqual([
        ['Active', undefined],
        ['To do', '#12 Inventory'],
    ]);
    await expect.poll(() => container.querySelector('[aria-busy="true"]')).toBeNull();

    request.mockResolvedValueOnce({
        status: 204,
        headers: {},
        data: '',
    } as never);
    click('section header button');
    click('[aria-label="Move right"]');
    await expect.poll(position).toEqual([
        ['To do', '#12 Inventory'],
        ['Active', undefined],
    ]);
    await expect.poll(() => container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(request.mock.lastCall?.[0]).toMatchObject({
        method: 'put',
        url: '/spaces/operations/columns',
        data: { seen: [2, 1], order: [1, 2] },
    });
    expect(request.mock.calls.filter(([config]) => config.method === 'get')).toHaveLength(0);
});

test('a superseded card move falls back to rereading the Space', async () => {
    const container = await openSpace('board');
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const request = vi.spyOn(http.getClient(), 'request');
    onTestFinished(() => request.mockRestore());

    request
        .mockResolvedValueOnce({
            status: 200,
            headers: { 'content-type': 'application/json' },
            data: JSON.stringify({
                states,
                current: { version: 2, value: { ...note.card.value, state: 2 } },
                superseded: true,
                conflict: null,
            }),
        } as never)
        .mockRejectedValueOnce(new Error('Reload requested'));

    click('article [data-move]');
    click('dialog button:not([aria-label])');
    await expect.poll(() => request.mock.calls.some(([config]) => config.method === 'get')).toBe(true);
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(en.unconfirmed);
});

test('a card move rereads the Space when the server removed a column concurrently', async () => {
    const columns: CardState[] = [...states, { id: 3, en: 'Review', es: 'Revisión', category: 'in_progress' }];
    const other: NoteRow = {
        ...note,
        number: 14,
        title: 'Audit',
        card: { version: 1, value: { ...note.card.value, state: 3 } },
    };
    const container = await openSpace('board', [note, other], columns);
    const click = (selector: string) => flushSync(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const request = vi.spyOn(http.getClient(), 'request');
    onTestFinished(() => request.mockRestore());

    request
        .mockResolvedValueOnce({
            status: 200,
            headers: { 'content-type': 'application/json' },
            data: JSON.stringify({
                states,
                current: { version: 2, value: { ...note.card.value, state: 2 } },
                superseded: false,
                conflict: null,
            }),
        } as never)
        .mockRejectedValueOnce(new Error('Reload requested'));

    click('[data-card="12"] [data-move]');
    click('dialog button:not([aria-label])');
    await expect.poll(() => request.mock.calls.some(([config]) => config.method === 'get')).toBe(true);
    expect(container.querySelector('[data-column="3"] [data-card="14"]')).toBeTruthy();
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(en.unconfirmed);
});

test('the initial view applies on entry, while a temporary visit to Notes survives refresh', async () => {
    const container = await openSpace(null, [note, plain], states, 'board');
    const selected = () => container.querySelector('[role=tab][aria-selected=true]')?.id;
    const visit = (id: string, initial_view: string) =>
        new Promise<void>((resolve) =>
            router.push({
                url: '/spaces/' + id,
                props: (props) => ({ ...props, space: { ...(props.space as ShownSpace), id, initial_view } }),
                preserveState: true,
                onFinish: () => resolve(),
            }),
        );
    expect(selected()).toBe('board');
    flushSync(() => container.querySelector<HTMLButtonElement>('#notes')!.click());
    await visit('operations', 'list');
    expect(selected()).toBe('notes');
    await visit('calls', 'notes');
    await visit('operations', 'list');
    expect(selected()).toBe('list');
});

test('the Space menu changes the next visit independently of the active tab and allows retry after a lost save', async () => {
    const container = await openSpace('board');
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Offline'));
    onTestFinished(() => request.mockRestore());
    const items = () => Array.from(container.querySelectorAll<HTMLButtonElement>('#space-menu [role=menuitemradio]'));
    const checked = () => items().filter((item) => item.getAttribute('aria-checked') === 'true');
    flushSync(() => container.querySelector<HTMLButtonElement>('[aria-controls=space-menu]')!.click());
    expect(items().map((item) => item.textContent)).toEqual([en.notes, en.board, en.list]);
    expect(checked()).toEqual([items()[0]]);
    flushSync(() => items()[2].click());
    expect(checked()).toEqual([items()[2]]);
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(en.unconfirmed);
    expect(request.mock.calls[0][0]).toMatchObject({
        method: 'put',
        url: '/spaces/operations/initial-view',
        data: { view: 'list' },
    });
    expect(request.mock.lastCall?.[0].method).toBe('get');
    expect(checked()).toHaveLength(0);
    expect(container.querySelector('[role=tab][aria-selected=true]')?.id).toBe('board');
    flushSync(() => items()[0].click());
    await expect.poll(() => request.mock.calls.filter(([config]) => config.method === 'put').length).toBe(2);
    expect(request.mock.calls[2][0].data).toEqual({ view: 'notes' });
    await expect.poll(() => checked().length).toBe(0);
});

test('phone navigation does not intercept the initial view choices with enlarged text', async () => {
    const { innerWidth, innerHeight } = window;
    const { style } = document.documentElement;
    const original = style.fontSize;
    onTestFinished(async () => {
        style.fontSize = original;
        await page.viewport(innerWidth, innerHeight);
    });
    await page.viewport(320, 568);
    style.fontSize = '200%';
    const container = await openSpace('board');
    container.id = 'app';
    flushSync(() => container.querySelector<HTMLButtonElement>('[aria-controls=space-menu]')!.click());
    const choices = container.querySelectorAll<HTMLElement>('#space-menu [role=menuitemradio]');
    expect(choices).toHaveLength(3);
    for (const choice of choices) {
        await expect
            .poll(() => {
                choice.scrollIntoView({ block: 'nearest' });
                const box = choice.getBoundingClientRect();
                return choice.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            })
            .toBe(true);
    }
});

test('holding a card in a single column opens the chosen gap and saves it for the next drag', async () => {
    const rows = [12, 13, 14].map((number, index) => ({
        ...note,
        number,
        position: index + 1,
        movement: 'move-' + number,
    }));
    const container = await openSpace('board', rows.toReversed(), [states[0]]);
    const order = () =>
        [...container.querySelectorAll<HTMLElement>('section article:not([hidden])')].map((card) =>
            Number(card.dataset.card),
        );
    const request = vi.spyOn(http.getClient(), 'request').mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({
            states: [states[0]],
            current: note.card,
            conflict: null,
            superseded: false,
            order: [12, 14, 13].map((number) => ({ number, movement: 'saved-' + number })),
        }),
    } as never);
    onTestFinished(() => request.mockRestore());
    expect(order()).toEqual([12, 13, 14]);
    const touch = touchCard(container, 'section [data-card="14"] button span');
    const { top, left } = container.querySelector('[data-card="13"] button span')!.getBoundingClientRect();
    touch('touchstart');
    await expect.poll(() => container.querySelector('[data-gap]')).toBeTruthy();
    touch('touchmove', left + 10, top + 8);
    expect(container.querySelector('[data-gap]')?.previousElementSibling?.getAttribute('data-card')).toBe('12');
    touch('touchend', left + 10, top + 8);
    expect(request.mock.lastCall?.[0].data).toMatchObject({
        placement: { movement: 'move-14', gap: { previous: 12, next: 13 } },
    });
    await expect.poll(order).toEqual([12, 14, 13]);
    await expect.poll(() => document.activeElement?.closest('article')?.dataset.card).toBe('14');
    expect(request).toHaveBeenCalledTimes(1);
});

test('letting go just outside the board cancels an active drag', async () => {
    const container = await openSpace('board', [
        { ...note, number: 14 },
        { ...note, movement: 'move-12' },
    ]);
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Unexpected save'));
    onTestFinished(() => request.mockRestore());
    const board = container.querySelector('[data-column="1"]')!.parentElement!.parentElement!;
    const touch = touchCard(container);
    const { left } = board.getBoundingClientRect();
    const { top } = container.querySelector('[data-card="14"]')!.getBoundingClientRect();
    touch('touchstart');
    await expect.poll(() => container.querySelector('[data-gap]')).toBeTruthy();
    touch('touchmove', left + 90, top + 15);
    touch('touchend', left - 12, top + 15);
    expect(request).not.toHaveBeenCalled();
});

test('a drop on a collapsed column still identifies the move seen at pickup', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1280, 800);
    const container = await openSpace(
        'board',
        [{ ...note, movement: 'move-12' }],
        [states[0], { ...states[1], category: 'finished' }],
    );
    const request = vi.spyOn(http.getClient(), 'request').mockRejectedValue(new Error('Offline'));
    onTestFinished(() => request.mockRestore());
    const touch = touchCard(container);
    const { left, width } = container.querySelector('[data-column="2"]')!.getBoundingClientRect();
    touch('touchstart');
    await expect.poll(() => container.querySelector('[data-gap]')).toBeTruthy();
    touch('touchmove', left + width / 2);
    touch('touchend', left + width / 2);
    expect(request.mock.calls[0][0].data).toMatchObject({ placement: { movement: 'move-12', gap: null } });
});

test('a stationary hold selects the card until the next tap chooses a gap or Escape cancels', async () => {
    const container = await openSpace(
        'board',
        [
            { ...note, number: 14 },
            { ...note, movement: 'move-12' },
        ],
        [states[0]],
    );
    const request = vi.spyOn(http.getClient(), 'request').mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({
            states: [states[0]],
            current: note.card,
            conflict: null,
            superseded: false,
            order: [12, 14].map((number) => ({ number, movement: 'saved-' + number })),
        }),
    } as never);
    onTestFinished(() => request.mockRestore());
    const select = async () => {
        const touch = touchCard(container);
        touch('touchstart');
        await expect.poll(() => container.querySelector('[data-gap]')).toBeTruthy();
        touch('touchend');
        expect(container.querySelector('[data-card="12"] button[aria-pressed="true"]')).toBeTruthy();
        expect(request).not.toHaveBeenCalled();
    };
    await select();
    flushSync(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(container.querySelector('[aria-pressed="true"]')).toBeNull();
    await select();
    const target = container.querySelector<HTMLElement>('[data-card="14"] button')!;
    const { left, top } = target.getBoundingClientRect();
    flushSync(() =>
        target.dispatchEvent(
            new MouseEvent('click', { bubbles: true, detail: 1, clientX: left + 15, clientY: top + 10 }),
        ),
    );
    expect(request.mock.calls[0][0].data).toMatchObject({
        placement: { movement: 'move-12', gap: { previous: null, next: 14 } },
    });
    await expect.poll(() => container.querySelector('article')?.dataset.card).toBe('12');
});
