import { expect, test, vi } from 'vite-plus/test';
import { WorkList } from '@/components/work/WorkList';
import { send, refresh } from '@/lib/api';
import { render } from './render';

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
    const { container } = render(<WorkList person={1} />);
    const titles = () => Array.from(container.querySelectorAll('li button > span:first-child'), (el) => el.textContent);
    await vi.waitFor(() => expect(titles()).toEqual(['Invoice', 'Order', 'Quote']));
    const [space, assignee] = container.querySelectorAll('select');
    async function choose(filter: HTMLSelectElement, value: string, expected: string[]) {
        filter.value = value;
        filter.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => expect(titles()).toEqual(expected));
    }
    await choose(assignee, 'agents', ['Invoice', 'Quote']);
    await choose(space, 'sales', ['Quote']);
    await choose(assignee, '3', ['Contract']);
    await choose(assignee, '1', ['Order']);
    await choose(assignee, '', ['Order', 'Quote', 'Contract']);
    await choose(space, 'billing', ['Invoice']);
    await choose(assignee, '3', []);
    expect(container.textContent).toContain('No cards match');
    container.querySelector('button')!.click();
    await vi.waitFor(() => expect(titles()).toHaveLength(4));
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
    const { container } = render(<WorkList person={1} />);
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
    const { container } = render(<WorkList person={1} />);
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
