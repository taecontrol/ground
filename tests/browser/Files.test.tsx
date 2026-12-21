import { expect, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { FilesSection } from '@/components/notes/Files';
import { refresh, send } from '@/lib/api';
import { render } from './render';

vi.mock('@/lib/api', () => ({ send: vi.fn(), refresh: vi.fn() }));

test('a failed restore keeps focus on Try again for the same removed file', async () => {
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
    const toggle = page.getByRole('button', { name: /Removed files/ }).element() as HTMLButtonElement;
    toggle.click();
    await expect.element(page.getByRole('button', { name: /Restore Floor plan/ })).toBeVisible();
    const restore = page.getByRole('button', { name: /Restore Floor plan/ }).element() as HTMLButtonElement;
    restore.focus();
    restore.click();
    await expect.poll(() => restore.getAttribute('aria-busy')).toBe('true');
    expect(restore.disabled).toBe(false);
    expect(document.activeElement).toBe(restore);
    request.resolve({ ok: false, status: 503, body: null });
    await expect.poll(() => restore.textContent).toContain('Try again');
    expect(document.activeElement).toBe(restore);
});
