import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { useInbox } from '@/components/inbox/useInbox';
import { send } from '@/lib/api';
import { render } from './render';

vi.mock('@/lib/api', () => ({ send: vi.fn(), refresh: vi.fn() }));

function Reader() {
    const { data } = useInbox(1);
    return data?.note?.body;
}

test('a failed background read keeps the open note until the next refresh checks access', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const reading = { person: 1, rows: [{ number: 42, revision: 1 }], note: { number: 42, body: 'Print quote' } };
    vi.mocked(send)
        .mockResolvedValueOnce({ ok: true, status: 200, body: reading })
        .mockResolvedValueOnce({ ok: false, status: 503, body: null })
        .mockResolvedValueOnce({ ok: true, status: 200, body: { person: 1, rows: [], note: null } });
    const { container } = render(<Reader />);
    await vi.waitFor(() => expect(container.textContent).toBe('Print quote'));
    await vi.advanceTimersByTimeAsync(5000);
    await new Promise(requestAnimationFrame);
    expect(container.textContent).toBe('Print quote');
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(container.textContent).toBe(''));
});
