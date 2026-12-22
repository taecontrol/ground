import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { SettingsDialog } from '@/components/spaces/SettingsDialog';
import { LocaleProvider } from '@/i18n/locale';
import * as api from '@/lib/api';
import type { ShownSpace } from '@/types';

vi.mock('@/lib/api', { spy: true });

test('a completed Space save keeps edits typed while it was in flight', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const space: ShownSpace = {
        id: 'operations',
        initial_view: 'notes',
        name: 'Operations',
        purpose: null,
        visibility: 'open',
        states: [],
        on_list: true,
        can_keep: false,
        is_admin: false,
        people: [{ id: 1, name: 'Ana', is_you: true }],
        assignees: [{ id: 1, name: 'Ana', kind: 'person' }],
        agents: [],
        history: null,
        candidates: null,
        trash_count: 0,
        trash: null,
    };
    const reply = Promise.withResolvers<api.Reply<unknown>>();
    const request = vi.mocked(api.send).mockReturnValueOnce(reply.promise);
    const reload = vi.mocked(api.reread).mockResolvedValueOnce(true);
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <SettingsDialog space={space} review={null} community="Acme" onClose={() => {}} />
                </LocaleProvider>,
            ),
        );
        const purpose = container.querySelector<HTMLInputElement>('#space-purpose')!;
        const type = (text: string) =>
            flushSync(() => {
                purpose.focus();
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(purpose, text);
                purpose.dispatchEvent(new Event('input', { bubbles: true }));
            });
        const save = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Save changes')!;
        type('Suppliers');
        flushSync(() => save.click());
        expect(request).toHaveBeenCalledWith('put', '/spaces/operations', { name: 'Operations', purpose: 'Suppliers' });
        type('Suppliers and deliveries');
        reply.resolve({ ok: true, status: 204, body: null });
        await expect.poll(() => save.getAttribute('aria-busy')).not.toBe('true');
        expect.soft(document.activeElement === purpose).toBe(true);
        expect(purpose.value).toBe('Suppliers and deliveries');
    } finally {
        request.mockRestore();
        reload.mockRestore();
        root.unmount();
        container.remove();
    }
});
