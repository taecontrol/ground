import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { StateEditor } from '@/components/spaces/States';
import { en } from '@/i18n/en';
import { LocaleProvider } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';

vi.mock('@/lib/api', { spy: true });

test('the state editor keeps the draft and distinguishes a failed reread from a competing edit', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
        const state = { id: 2, en: 'Doing', es: 'En curso', finished: false };
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <StateEditor space="operations" state={state} onSave={() => {}} onCancel={() => {}} />
                </LocaleProvider>,
            ),
        );
        const name = container.querySelector<HTMLInputElement>('#state-name')!;
        flushSync(() => {
            name.setRangeText('Inspection', 0, name.value.length);
            name.dispatchEvent(new Event('input', { bubbles: true }));
        });
        for (const [status, fresh, message] of [
            [0, null, en.unconfirmed],
            [0, {}, en.unanswered],
            [409, {}, en.stateChanged],
        ] as const) {
            vi.mocked(send).mockResolvedValueOnce({ ok: false, status, body: null });
            vi.mocked(refresh).mockResolvedValueOnce(fresh);
            flushSync(() => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
            await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(message);
            expect(name.value).toBe('Inspection');
            expect(document.activeElement).toBe(name);
        }
    } finally {
        root.unmount();
        container.remove();
    }
});
