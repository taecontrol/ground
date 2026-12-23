import '../../resources/css/app.css';
import { page } from 'vite-plus/test/browser';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { WorkList } from '@/components/work/WorkList';
import type { Work } from '@/components/work/work';
import { send, refresh } from '@/lib/api';
import { renderPage } from './render';

vi.mock('@/lib/api', () => ({ send: vi.fn(), refresh: vi.fn() }));

const ana = { id: 1, name: 'Ana', kind: 'person' };
const atlas = { id: 2, name: 'Atlas', kind: 'agent' };
const iris = { id: 3, name: 'Iris', kind: 'agent' };
const spaces = [
    { id: 'billing', name: 'Billing', visibility: 'open' },
    { id: 'sales', name: 'Sales', visibility: 'members_only' },
];
const card = {
    category: 'pending',
    en: 'Backlog',
    es: 'Cola',
    space: 'sales',
    by: ana,
    assigned: '2026-12-01T10:00:00Z',
    changed: '2026-12-03T12:00:00Z',
};
const rows = [
    { ...card, number: 5, title: 'Order', assignee: ana },
    { ...card, number: 6, title: 'Quote', assignee: atlas, own_agent: true },
    { ...card, number: 7, title: 'Invoice', assignee: atlas, own_agent: true, space: 'billing' },
    { ...card, number: 8, title: 'Contract', assignee: iris },
];

test('Work starts with me and my agents, then intersects Space and assignee', async () => {
    vi.mocked(send).mockResolvedValue({ ok: true, status: 200, body: { person: 1, spaces, rows } });
    const { container } = renderPage(<WorkList person={1} />, '/work');
    const titles = () => Array.from(container.querySelectorAll('li button > span:first-child'), (el) => el.textContent);
    await vi.waitFor(() => expect(titles()).toEqual(['#7 Invoice', '#5 Order', '#6 Quote']));
    const [space, assignee] = container.querySelectorAll('select');
    async function choose(filter: HTMLSelectElement, value: string, expected: string[]) {
        filter.value = value;
        filter.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => expect(titles()).toEqual(expected));
    }
    await choose(assignee, 'agents', ['#7 Invoice', '#6 Quote']);
    await choose(space, 'sales', ['#6 Quote']);
    await choose(assignee, '3', ['#8 Contract']);
    await choose(assignee, '1', ['#5 Order']);
    await choose(assignee, '', ['#5 Order', '#6 Quote', '#8 Contract']);
    await choose(space, 'billing', ['#7 Invoice']);
    await choose(assignee, '3', []);
    expect(container.textContent).toContain('No cards match');
    container.querySelector('button')!.click();
    await vi.waitFor(() => expect(titles()).toHaveLength(4));
});

test('narrow Work groups each Space by progress and keeps assignment details in the preview', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const inReview = rows.map((row) => (row.number === 6 ? { ...row, category: 'in_progress', en: 'Review' } : row));
    let mixed = inReview;
    vi.mocked(send).mockImplementation(async (_, path) => ({
        ok: true,
        status: 200,
        body: path === '/work/cards' ? { person: 1, spaces, rows: mixed } : { body: 'Draft quote', citations: [] },
    }));
    const { container, opened } = renderPage(<WorkList person={1} />, '/work');
    await opened;
    const headings = () => Array.from(container.querySelectorAll('h2 > span:last-child, h3'), (el) => el.textContent);
    await vi.waitFor(() => expect(headings()).toEqual(['Billing', 'Pending', 'Sales', 'In progress', 'Pending']));
    const sales = container.querySelectorAll('section')[1];
    const titles = () => Array.from(sales.querySelectorAll('li button > span:first-child'), (el) => el.textContent);
    expect(titles()).toEqual(['#6 Quote', '#5 Order']);
    const quote = sales.querySelector('button')!;
    expect(quote.innerText).toContain('Review');
    expect(quote.innerText).toContain('Atlas');
    expect(quote.innerText).not.toContain('Ana');
    quote.focus();
    quote.click();
    await vi.waitFor(() => expect(container.querySelector('dialog')?.innerText).toContain('Assigned by Ana'));
    expect(container.querySelector('dialog h2')?.textContent).toBe('#6 Quote');
    expect(Array.from(container.querySelectorAll<HTMLTimeElement>('dialog time'), (el) => el.dateTime)).toEqual([
        card.assigned,
        card.changed,
    ]);
    mixed = rows;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(titles()).toEqual(['#5 Order', '#6 Quote']));
    window.history.back();
    await vi.waitFor(() => expect(container.querySelector('dialog')).toBeNull());
    expect(document.activeElement).toBe(quote);
    mixed = inReview;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(titles()).toEqual(['#6 Quote', '#5 Order']));
    expect(document.activeElement).toBe(quote);
    await page.viewport(1200, 844);
    await vi.waitFor(() => expect(headings()).toEqual(['Billing', 'Sales']));
    expect(titles()).toEqual(['#5 Order', '#6 Quote']);
    expect(sales.querySelectorAll('button')[1].innerText).toContain('Ana');
    expect(document.activeElement).toBe(quote);
});

test('returning to narrow Work restores the scroll position after grouping', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const initial: Work = {
        person: 1,
        spaces: [{ id: 'sales', name: 'Sales', visibility: 'open', purpose: null }],
        rows: Array.from({ length: 12 }, (_, number) => ({
            ...card,
            number,
            title: 'Quote ' + number,
            category: number % 2 ? 'in_progress' : 'pending',
            assignee: { ...ana, kind: 'person' },
            by: { ...ana, kind: 'person' },
            own_agent: false,
        })),
    };
    const list = (
        <div className="flex h-96 flex-col">
            <WorkList person={1} initial={initial} />
        </div>
    );
    const { container, show, opened } = renderPage(list, '/work');
    await opened;
    const pane = () => container.querySelector<HTMLElement>('[data-keeps-place]')!;
    pane().scrollTop = pane().scrollHeight;
    const bottom = pane().scrollTop;
    expect(bottom).toBeGreaterThan(0);
    pane().dispatchEvent(new Event('scroll'));
    show(null);
    show(list);
    expect(pane().scrollTop).toBe(bottom);
    pane().scrollTop = 0;
    pane().dispatchEvent(new Event('scroll'));
});

test('an address opens the card of anyone the person can see', async () => {
    vi.mocked(send).mockImplementation(async (_, path) => ({
        ok: true,
        status: 200,
        body: path === '/work/cards' ? { person: 1, spaces, rows } : { body: 'Terms', citations: [] },
    }));
    window.history.pushState(window.history.state ?? {}, '', '/work?card=8');
    const { container, opened } = renderPage(<WorkList person={1} />, '/work?card=8');
    await opened;
    await vi.waitFor(() => expect(container.querySelector('dialog')?.textContent).toContain('Contract'));
    expect(window.location.search).toBe('?card=8');
});

test('an address with a card that is gone shows the list without going back', async () => {
    vi.mocked(send).mockImplementation(async (_, path) => ({
        ok: true,
        status: 200,
        body: path === '/work/cards' ? { person: 1, spaces, rows } : { body: 'Terms', citations: [] },
    }));
    const back = vi.spyOn(window.history, 'back');
    onTestFinished(() => back.mockRestore());
    window.history.pushState(window.history.state ?? {}, '', '/work');
    const { container, opened } = renderPage(<WorkList person={1} />, '/work');
    await opened;
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(3));
    container.querySelector<HTMLButtonElement>('li button')!.click();
    await vi.waitFor(() => expect(container.querySelector('dialog')).toBeTruthy());

    vi.mocked(send).mockImplementation(async (_, path) =>
        path === '/work/cards'
            ? { ok: true, status: 200, body: { person: 1, spaces, rows: rows.slice(0, 2) } }
            : { ok: false, status: 404, body: null },
    );
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(container.querySelector('dialog')).toBeNull());
    expect(window.location.pathname + window.location.search).toBe('/work');
    expect(back).not.toHaveBeenCalled();
});

test('after removal a refreshed list drops the Space, its selected note and its filter choices', async () => {
    let removed = false;
    vi.mocked(send).mockImplementation(async (_, path) => ({
        ok: true,
        status: 200,
        body:
            path === '/work/cards'
                ? { person: 1, spaces: removed ? spaces.slice(0, 1) : spaces, rows: removed ? rows.slice(2, 3) : rows }
                : { body: 'Draft quote', citations: [] },
    }));
    const { container } = renderPage(<WorkList person={1} />, '/work');
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(3));
    container.querySelectorAll('li button')[2].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector('dialog')).toBeTruthy());
    removed = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.querySelector('dialog')).toBeNull());
    expect(container.textContent).not.toMatch(/Sales|Iris|Quote/);
    expect(container.textContent).toContain('Invoice');
    expect(refresh).toHaveBeenCalledWith(['spaces']);
});

test('finishing the last card keeps the selected assignee until the filter is cleared', async () => {
    vi.mocked(send).mockResolvedValue({ ok: true, status: 200, body: { person: 1, spaces, rows } });
    const { container } = renderPage(<WorkList person={1} />, '/work');
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(3));
    const assignee = container.querySelectorAll('select')[1];
    assignee.value = '3';
    assignee.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(1));
    vi.mocked(send).mockResolvedValue({ ok: true, status: 200, body: { person: 1, spaces, rows: rows.slice(0, 3) } });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.textContent).toContain('No cards match'));
    expect(assignee.selectedOptions[0].textContent).toContain('Iris');
    container.querySelector('button')!.click();
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(3));
});

test('Work renders initial page data without an immediate fetch and refreshes on visibility change', async () => {
    vi.mocked(send).mockClear();
    const initial: Work = {
        person: 1,
        spaces: spaces.map((s) => ({ ...s, purpose: null, visibility: s.visibility as 'open' | 'members_only' })),
        rows: rows.map((r) => ({
            ...r,
            category: 'pending' as const,
            own_agent: 'own_agent' in r && Boolean(r.own_agent),
            assignee: { ...r.assignee, kind: r.assignee.kind as 'person' | 'agent' },
            by: { ...r.by, kind: r.by.kind as 'person' | 'agent' },
        })),
    };
    const { container, show } = renderPage(<WorkList person={1} initial={initial} />, '/work');
    expect(container.querySelectorAll('li')).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
    show(<WorkList person={1} />);
    expect(container.querySelectorAll('li')).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
    show(<WorkList key="returned" person={1} />);
    expect(container.querySelectorAll('li')).toHaveLength(3);
    expect(send).not.toHaveBeenCalled();
    vi.mocked(send).mockResolvedValue({ ok: true, status: 200, body: { person: 1, spaces, rows: rows.slice(0, 1) } });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(1));
    expect(send).toHaveBeenCalledTimes(1);
});

test('Work opened in a hidden tab refreshes immediately when first shown', async () => {
    vi.mocked(send).mockClear();
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    onTestFinished(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    });
    const initial: Work = {
        person: 1,
        spaces: spaces.map((s) => ({ ...s, purpose: null, visibility: s.visibility as 'open' | 'members_only' })),
        rows: rows.map((r) => ({
            ...r,
            category: 'pending' as const,
            own_agent: 'own_agent' in r && Boolean(r.own_agent),
            assignee: { ...r.assignee, kind: r.assignee.kind as 'person' | 'agent' },
            by: { ...r.by, kind: r.by.kind as 'person' | 'agent' },
        })),
    };
    const { container } = renderPage(<WorkList person={1} initial={initial} />, '/work');
    expect(send).not.toHaveBeenCalled();
    vi.mocked(send).mockResolvedValue({
        ok: true,
        status: 200,
        body: { person: 1, spaces: spaces.slice(0, 1), rows: rows.slice(2, 3) },
    });
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(1));
    expect(send).toHaveBeenCalledTimes(1);
});
