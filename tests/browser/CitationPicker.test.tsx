import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { NoteReader } from '@/components/notes/NoteReader';
import { LocaleProvider } from '@/i18n/locale';
import { send } from '@/lib/api';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));
vi.mock('@inertiajs/react', async (original) => ({
    ...(await original<typeof import('@inertiajs/react')>()),
    usePage: () => ({ props: {} }),
}));

test('the citation picker follows the displayed Space groups when choosing with the keyboard', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    vi.mocked(send)
        .mockResolvedValueOnce({
            ok: true,
            status: 200,
            body: [
                { number: 11, title: 'Terms', space: 'billing', space_name: 'Billing' },
                { number: 12, title: 'Suppliers', space: 'operations', space_name: 'Operations' },
                { number: 13, title: 'Refunds', space: 'billing', space_name: 'Billing' },
            ],
        })
        .mockResolvedValue({ ok: false, status: 422, body: null });
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <NoteReader
                        space="billing"
                        note={null}
                        tagChoices={[]}
                        writable
                        joinPrompt={null}
                        guide={false}
                        backLabel="Notes"
                        onOpenNote={() => {}}
                        onClose={() => {}}
                        onHistory={() => {}}
                        onProblem={() => {}}
                    />
                </LocaleProvider>,
            ),
        );
        const editor = container.querySelector<HTMLElement>('[contenteditable=true]')!;
        editor.focus();
        document.execCommand('insertText', false, '#');
        const options = () => [...document.querySelectorAll('[role=listbox] [role=option]')];
        await expect
            .poll(() => options().map((row) => row.textContent))
            .toEqual(['Terms#11', 'Refunds#13', 'Suppliers#12']);
        for (const key of ['ArrowDown', 'Enter']) {
            flushSync(() =>
                editor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
            );
        }
        expect(editor.textContent?.trim()).toBe('#13');
    } finally {
        root.unmount();
        container.remove();
    }
});
