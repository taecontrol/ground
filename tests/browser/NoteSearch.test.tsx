import { flushSync } from 'react-dom';
import { expect, test, vi } from 'vite-plus/test';
import { NoteSearch } from '@/components/search/NoteSearch';
import { enter, render } from './render';
import { send } from '@/lib/api';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));

test('quick navigation waits for the current query and returns to the selected result and then the draft', async () => {
    const notes = [142, 87].map((number) => ({
        number,
        title: 'Invoice ' + number,
        body: 'Payment terms',
        tags: [],
        citations: [],
        space: 'sales',
        finished: false,
    }));
    const results = (hits: typeof notes) => ({
        ok: true,
        status: 200,
        body: { hits, spaces: { sales: { name: 'Sales', states: [] } }, tags: [], assignees: {} },
    });
    const refresh = Promise.withResolvers<{ ok: boolean; status: number; body: (typeof notes)[number] }>();
    const returning = Promise.withResolvers<ReturnType<typeof results>>();
    const ready = Promise.withResolvers<ReturnType<typeof results>>();
    const searches = [ready.promise, returning.promise];
    const previews = [Promise.resolve({ ok: true, status: 200, body: notes[1] }), refresh.promise];
    vi.mocked(send).mockImplementation(async (method, url, data) => {
        if (method === 'post' && url === '/note-search') {
            const { q } = data as { q: string };
            if (q === '#142') return results([notes[0]]);
            if (q === 'inv') return searches.shift() ?? results(notes);
            return results([]);
        }
        if (method === 'get' && url === '/note-search/87') return previews.shift()!;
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
    enter(input, '#142');
    await expect.poll(() => container.querySelector('[aria-selected=true]')?.id).toBe('result-142');
    enter(input, 'inv');
    key('ArrowDown');
    key('Enter');
    ready.resolve(results(notes));
    await vi.waitFor(() => expect(container.querySelector('article .tiptap')?.textContent).toBe('Payment terms'), {
        timeout: 3000,
    });
    expect(container.querySelector('article h2')?.textContent).toBe('Invoice 87');
    expect(container.querySelector('article h2 a')?.getAttribute('href')).toBe('/notes/87');
    const dialog = container.querySelector('dialog')!;
    const article = dialog.querySelector('article')!;
    flushSync(() => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(dialog.querySelector('article')).toBe(article);
    refresh.resolve({ ok: true, status: 200, body: { ...notes[1], title: 'Updated invoice' } });
    await vi.waitFor(() => expect(article.querySelector('h2')?.textContent).toBe('Updated invoice'));
    flushSync(() => {
        dialog.dispatchEvent(new Event('cancel', { cancelable: false }));
        dialog.close();
    });
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    expect(dialog.querySelector('article')).toBe(article);
    returning.resolve(results(notes));
    await vi.waitFor(() => expect(container.querySelector('[aria-selected=true]')?.id).toBe('result-87'));
    expect(document.activeElement).toBe(container.querySelector('[role=combobox]'));
    expect((document.activeElement as HTMLInputElement).value).toBe('inv');
    escape();
    expect(document.activeElement).toBe(draft);
    expect(window.getSelection()?.anchorNode).toBe(draft.firstChild);
    expect(window.getSelection()?.anchorOffset).toBe(3);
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
