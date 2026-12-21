import { router } from '@inertiajs/react';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { StateEditor, States } from '@/components/spaces/States';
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

test.each([0, 409])(
    'deletion preserves the reviewed counts and reports an unverified destination after HTTP %i',
    async (status) => {
        const source = { id: 1, en: 'Review', es: 'Revisión', category: 'pending' as const };
        const done = { id: 2, en: 'Done', es: 'Terminada', category: 'finished' as const };
        const counts = { active: 0, trash: 1 };
        const space = { id: 'print', states: [source, done], state_counts: { 1: counts } };
        const view = (props: typeof space) => <States space={props} onClose={() => {}} onBack={() => {}} />;
        const { container, show } = render(view(space));
        const clear = vi.spyOn(router, 'clearHistory');
        onTestFinished(() => clear.mockRestore());
        const click = (selector: string) => flushSync(() => container.querySelector<HTMLElement>(selector)!.click());
        click('[data-state="1"]');
        const name = container.querySelector<HTMLInputElement>('#state-name')!;
        enter(name, 'Draft');
        click('[data-delete]');
        expect(container.querySelector('h2')?.textContent).toContain('Review');
        flushSync(() =>
            Array.from(container.querySelectorAll('button'))
                .find((b) => b.textContent === en.cancel && b.checkVisibility())!
                .click(),
        );
        expect(name.value).toBe('Draft');
        expect(document.activeElement).toBe(container.querySelector('[data-delete]'));
        click('[data-delete]');
        const button = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent === en.moveAndDelete,
        )!;
        expect(button.disabled).toBe(true);
        click('[name=destination]');
        expect(container.textContent).toContain(en.finishStateCards);
        show(view({ ...space, state_counts: { 1: { active: 1, trash: 0 } } }));
        vi.mocked(send).mockResolvedValueOnce({ ok: false, status, body: null });
        vi.mocked(refresh).mockResolvedValueOnce({ space: { ...space, states: [done] } });
        flushSync(() => button.click());
        await expect.poll(() => container.querySelector('[name=destination]')).toBeNull();
        expect(vi.mocked(send).mock.lastCall?.[2]).toEqual({
            change: { kind: 'delete', seen: source, destination: done, counts },
        });
        expect(container.querySelector('[role=alert]')?.textContent).toBe(en.checkStateHistory);
        expect(document.activeElement).toBe(container.querySelector('h2'));
    },
);
