import { expect, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser';
import { FilesSection } from '@/components/notes/Files';
import { refresh, send } from '@/lib/api';
import { render } from './render';

vi.mock('@/lib/api', () => ({ send: vi.fn(), refresh: vi.fn() }));

test('a failed keyboard restore keeps focus on Try again for the same removed file', async () => {
    const file = {
        id: 'plan',
        revision: 1,
        name: 'Floor plan.pdf',
        size: 2048,
        by: { name: 'Mara Gil', kind: 'person', client: 'web' } as const,
        at: '2026-12-01T10:00:00Z',
    };
    const request = Promise.withResolvers<Awaited<ReturnType<typeof send>>>();
    vi.mocked(send).mockReturnValue(request.promise);
    vi.mocked(refresh).mockResolvedValue({ note: { number: 1, files: [], removed_files: [file] } });
    render(
        <FilesSection
            number={1}
            id="files"
            files={[]}
            removed={[file]}
            uploads={[]}
            writable
            focus={null}
            onPick={vi.fn()}
            onProblem={vi.fn()}
        />,
    );
    await page.getByRole('button', { name: /Removed files/ }).click();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('button', { name: /Restore Floor plan/ })).toHaveAttribute('aria-busy', 'true');
    request.resolve({ ok: false, status: 503, body: null });
    await expect.element(page.getByRole('button', { name: /Try again Floor plan/ })).toHaveFocus();
});
