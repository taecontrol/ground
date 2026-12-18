import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vite-plus/test';
import { CardFilters, CardList, type Filters } from '@/components/spaces/CardList';
import { LocaleProvider } from '@/i18n/locale';
import type { CardRow } from '@/components/notes/cards';

test('list filters intersect by id and tag, even when two states have the same name', () => {
    const states = [1, 2].map((id) => ({ id, en: 'Review', es: 'Revisión', finished: id === 2 }));
    const rows = [
        [1, 1, 'blue'],
        [2, 1, 'blue'],
        [2, 2, 'blue'],
        [2, 1, 'blueberry'],
    ].map(([state, id, tag], number) => ({
        number,
        title: 'Card ' + number,
        tags: [tag],
        assignee_has_access: true,
        card: {
            version: 1,
            value: {
                state,
                assignee: { id, name: 'Ana', kind: id === 2 ? 'agent' : 'person' },
                due: null,
                external_reference: null,
            },
        },
    })) as CardRow[];
    function List() {
        const [filters, setFilters] = useState<Filters>({});
        return (
            <>
                <CardFilters cards={rows} states={states} filters={filters} setFilters={setFilters} />
                <CardList cards={rows} states={states} filters={filters} openNote={() => {}} />
            </>
        );
    }
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <List />
                </LocaleProvider>,
            ),
        );
        const choose = (label: string, value: string) => {
            const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
            select.value = value;
            flushSync(() => select.dispatchEvent(new Event('change', { bubbles: true })));
        };
        const visible = () => [...container.querySelectorAll<HTMLElement>('[data-row]')].map((row) => row.dataset.row);
        expect(visible()).toEqual(['0', '1', '2', '3']);
        expect(container.querySelector('[data-row="2"]')?.textContent).toContain('Agent');
        expect(container.querySelector('[data-row="1"]')?.textContent).not.toContain('Agent');
        choose('State', '2');
        expect(visible()).toEqual(['1', '2', '3']);
        choose('Assignee', '1');
        expect(visible()).toEqual(['1', '3']);
        choose('Tag', 'blue');
        expect(visible()).toEqual(['1']);
    } finally {
        root.unmount();
        container.remove();
    }
});
