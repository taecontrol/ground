import { router } from '@inertiajs/react';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { NoteSearch } from '@/components/search/NoteSearch';
import { enter, render } from './render';
import { send } from '@/lib/api';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));

const notes = [142, 87].map((number) => ({
    number,
    title: 'Invoice ' + number,
    excerpt: 'Payment terms',
    tags: [],
    space: 'sales',
    finished: false,
}));
const results = (hits: typeof notes) => ({
    ok: true,
    status: 200,
    body: { hits, spaces: { sales: { name: 'Sales', states: [] } }, tags: [], assignees: {} },
});

test('Enter waits for the current results and opens the selected note page directly', async () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
    onTestFinished(() => visit.mockRestore());
    const ready = Promise.withResolvers<ReturnType<typeof results>>();
    vi.mocked(send).mockImplementation(async (method, url, data) => {
        if (method === 'post' && url === '/note-search') {
            const { q } = data as { q: string };
            if (q === '#142') return results([notes[0]]);
            if (q === 'inv') return ready.promise;
            return results([]);
        }
        return { ok: false, status: 404, body: null };
    });
    const key = (key: string, ctrlKey = false) =>
        flushSync(() => {
            document.activeElement?.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key,
                    ctrlKey,
                    metaKey: ctrlKey && /Mac/.test(navigator.platform),
                    bubbles: true,
                    cancelable: true,
                }),
            );
        });
    const escape = () =>
        flushSync(() => {
            container.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
        });
    const { container } = render(
        <>
            <div contentEditable />
            <NoteSearch />
        </>,
    );
    const draft = container.querySelector<HTMLElement>('[contenteditable]')!;
    draft.textContent = 'Draft';
    draft.focus();
    window.getSelection()!.collapse(draft.firstChild, 3);
    key('k', true);
    const input = container.querySelector<HTMLInputElement>('[role=combobox]')!;
    expect(document.activeElement).toBe(input);
    escape();
    expect(document.activeElement).toBe(draft);
    expect(window.getSelection()?.anchorNode).toBe(draft.firstChild);
    expect(window.getSelection()?.anchorOffset).toBe(3);
    key('k', true);
    const search = container.querySelector<HTMLInputElement>('[role=combobox]')!;
    enter(search, '#142');
    await expect.poll(() => container.querySelector('[aria-selected=true]')?.id).toBe('result-142');
    expect(container.querySelector('#result-142 strong')?.textContent).toBe('#142 Invoice 142');
    enter(search, 'inv');
    key('ArrowDown');
    key('Enter');
    expect(visit).not.toHaveBeenCalled();
    ready.resolve(results(notes));
    await vi.waitFor(() => expect(visit).toHaveBeenCalledExactlyOnceWith('/notes/87', expect.anything()));
});

test('clicking a refreshed result keeps the query available for retry if the note page fails to load', async () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
    onTestFinished(() => visit.mockRestore());
    const refresh = Promise.withResolvers<ReturnType<typeof results>>();
    vi.mocked(send).mockResolvedValue(results(notes));
    const { container } = render(<NoteSearch />);
    flushSync(() => container.querySelector<HTMLButtonElement>('button')!.click());
    const input = container.querySelector<HTMLInputElement>('[role=combobox]')!;
    enter(input, 'invoice');
    await expect.poll(() => container.querySelector('#result-87')?.textContent).toContain('Invoice');
    const row = container.querySelector<HTMLElement>('#result-87')!;
    vi.mocked(send).mockReturnValueOnce(refresh.promise);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(container.querySelector('#result-87')).toBe(row);
    refresh.resolve(results([notes[0], { ...notes[1], title: 'Updated invoice' }]));
    await expect.poll(() => row.textContent).toContain('Updated invoice');
    flushSync(() => row.click());
    expect(visit).toHaveBeenCalledExactlyOnceWith('/notes/87', expect.anything());
    flushSync(() => visit.mock.lastCall![1]!.onNetworkError!(new Error('offline')));
    expect(container.querySelector('[role=alert]')).toBeTruthy();
    expect(input.value).toBe('invoice');
    flushSync(() => container.querySelector<HTMLButtonElement>('[role=alert] + button')!.click());
    expect(visit).toHaveBeenNthCalledWith(2, '/notes/87', expect.anything());
    expect(container.querySelector('[role=alert]')).toBeNull();
});

test('rapid typing debounces search requests and preserves the prefetch cache', async () => {
    vi.mocked(send).mockReset();
    vi.mocked(send).mockResolvedValue({
        ok: true,
        status: 200,
        body: { hits: [], spaces: {}, tags: [], assignees: {} },
    });
    const { container } = render(<NoteSearch />);
    flushSync(() => {
        container.querySelector<HTMLButtonElement>('button')!.click();
    });
    const input = container.querySelector<HTMLInputElement>('[role=combobox]')!;
    await vi.waitFor(() => expect(vi.mocked(send)).toHaveBeenCalledTimes(1));
    vi.mocked(send).mockClear();

    enter(input, 'b');
    enter(input, 'bi');
    enter(input, 'bil');
    enter(input, 'billing');

    await vi.waitFor(() => expect(vi.mocked(send)).toHaveBeenCalledTimes(1));
    const call = vi.mocked(send).mock.calls[0];
    expect(call[0]).toBe('post');
    expect(call[1]).toBe('/note-search');
    expect(call[2]).toMatchObject({ q: 'billing' });
    expect(call[6]).toBe(false);
});
