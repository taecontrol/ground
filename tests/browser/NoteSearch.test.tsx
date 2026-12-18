import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { NoteSearch } from '@/components/search/NoteSearch';
import { LocaleProvider } from '@/i18n/locale';
import { send } from '@/lib/api';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));

test('quick navigation waits for the current query and returns to the selected result and then the draft', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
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
    vi.mocked(send)
        .mockResolvedValueOnce(results([]))
        .mockReturnValueOnce(ready.promise)
        .mockResolvedValueOnce({ ok: true, status: 200, body: notes[1] })
        .mockReturnValueOnce(refresh.promise)
        .mockReturnValueOnce(returning.promise)
        .mockResolvedValue(results(notes));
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
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <div contentEditable />
                    <NoteSearch />
                </LocaleProvider>,
            ),
        );
        const draft = container.querySelector<HTMLElement>('[contenteditable]')!;
        draft.textContent = 'Draft';
        draft.focus();
        window.getSelection()!.collapse(draft.firstChild, 3);
        key('k', true);
        const input = container.querySelector<HTMLInputElement>('[role=combobox]')!;
        expect(document.activeElement).toBe(input);
        flushSync(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'inv');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        key('ArrowDown');
        key('Enter');
        ready.resolve(results(notes));
        await vi.waitFor(() => expect(container.querySelector('article .tiptap')?.textContent).toBe('Payment terms'), {
            timeout: 3000,
        });
        expect(container.querySelector('article h2')?.textContent).toBe('Invoice 87');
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
    } finally {
        root.unmount();
        container.remove();
    }
});
