import { flushSync } from 'react-dom';
import { expect, test, vi } from 'vite-plus/test';
import { NoteReader } from '@/components/notes/NoteReader';
import { send } from '@/lib/api';
import { render } from './render';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));
vi.mock('@inertiajs/react', async (original) => ({
    ...(await original<typeof import('@inertiajs/react')>()),
    usePage: () => ({ props: {} }),
}));

test('the citation picker follows the displayed Space groups when choosing with the keyboard', async () => {
    vi.mocked(send)
        .mockResolvedValueOnce({
            ok: true,
            status: 200,
            body: [
                { number: 11, title: 'Invoice terms', space: 'billing', space_name: 'Billing' },
                { number: 12, title: 'Invoice suppliers', space: 'operations', space_name: 'Operations' },
                { number: 13, title: 'Invoice refunds', space: 'billing', space_name: 'Billing' },
            ],
        })
        .mockResolvedValue({ ok: false, status: 422, body: null });
    const { container } = render(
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
        />,
    );
    const editor = container.querySelector<HTMLElement>('[contenteditable=true]')!;
    editor.focus();
    document.execCommand('insertText', false, '#invoice');
    const options = () => [...document.querySelectorAll('[role=listbox] [role=option]')];
    await expect
        .poll(() => options().map((row) => row.textContent))
        .toEqual(['Invoice terms#11', 'Invoice refunds#13', 'Invoice suppliers#12']);
    expect(vi.mocked(send).mock.calls[0].slice(0, 2)).toEqual(['get', '/citable-notes?q=invoice']);
    const selected = () => options().filter((row) => row.getAttribute('aria-selected') === 'true');
    const press = (key: string) =>
        flushSync(() => editor.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    press('ArrowDown');
    expect(selected()).toEqual([options()[1]]);
    flushSync(() => options()[2].dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
    expect(selected()).toEqual([options()[2]]);
    press('ArrowUp');
    expect(selected()).toEqual([options()[1]]);
    press('Enter');
    expect(editor.textContent?.trim()).toBe('#13');
});
