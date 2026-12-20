import { router } from '@inertiajs/react';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { StateEditor } from '@/components/spaces/States';
import { en } from '@/i18n/en';
import { refresh, send } from '@/lib/api';
import { enter, render } from './render';

vi.mock('@/lib/api', { spy: true });

test('the state editor keeps the draft and distinguishes a failed reread from a competing edit', async () => {
    const state = { id: 2, en: 'Doing', es: 'En curso', category: 'in_progress' as const };
    const { container } = render(
        <StateEditor space="operations" state={state} onSave={() => {}} onCancel={() => {}} />,
    );
    const name = container.querySelector<HTMLInputElement>('#state-name')!;
    enter(name, 'Inspection');
    const finished = container.querySelector<HTMLInputElement>('input[value="finished"]')!;
    flushSync(() => finished.click());
    const clear = vi.spyOn(router, 'clearHistory');
    onTestFinished(() => clear.mockRestore());
    for (const [status, fresh, message] of [
        [0, null, en.unconfirmed],
        [0, {}, en.unanswered],
        [409, {}, en.stateChanged],
        [503, {}, en.actionFailed],
    ] as const) {
        vi.mocked(send).mockResolvedValueOnce({ ok: false, status, body: null });
        vi.mocked(refresh).mockResolvedValueOnce(fresh);
        flushSync(() => name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
        await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(message);
        expect(vi.mocked(send).mock.lastCall?.slice(0, 3)).toEqual([
            'put',
            '/spaces/operations/states',
            { change: { kind: 'edit', seen: state, name: 'Inspection', category: 'finished' } },
        ]);
        expect(clear).toHaveBeenCalledOnce();
        clear.mockClear();
        expect(finished.checked).toBe(true);
        expect(name.value).toBe('Inspection');
        expect(document.activeElement).toBe(name);
    }
});
