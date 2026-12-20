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
    const reading = {
        person: 1,
        snoozed: [],
        rows: [{ number: 42, revision: 1 }],
        note: { number: 42, body: 'Print quote' },
    };
    vi.mocked(send)
        .mockResolvedValueOnce({ ok: true, status: 200, body: reading })
        .mockResolvedValueOnce({ ok: false, status: 503, body: null })
        .mockResolvedValueOnce({ ok: true, status: 200, body: { person: 1, snoozed: [], rows: [], note: null } });
    const { container } = render(<Reader />);
    await vi.waitFor(() => expect(container.textContent).toBe('Print quote'));
    await vi.advanceTimersByTimeAsync(5000);
    await new Promise(requestAnimationFrame);
    expect(container.textContent).toBe('Print quote');
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(container.textContent).toBe(''));
});

function Schedule() {
    const { data, selected, act, busy, problem } = useInbox(1);
    return (
        <>
            <button type="button" onClick={() => void act({ until: '2027-01-02' })}>
                Tomorrow
            </button>
            {!busy && (
                <output>{problem?.date ?? (selected?.number === data?.note?.number ? data?.note?.body : '')}</output>
            )}
        </>
    );
}

test('a lost snooze response still opens the next current note without waiting for a poll', async () => {
    const first = { number: 42, revision: 1, until: null };
    const next = { number: 43, revision: 1, until: null };
    const today = '2027-01-01';
    const initial = { person: 1, today, rows: [first, next], snoozed: [], note: { number: 42, body: 'Quote' } };
    vi.mocked(send)
        .mockResolvedValueOnce({ ok: true, status: 200, body: initial })
        .mockResolvedValueOnce({ ok: false, status: 0, body: null })
        .mockImplementationOnce(async (_, path) => {
            const expanded = new URL(path, location.href).searchParams.get('later') === 'true';
            return {
                ok: true,
                status: 200,
                body: {
                    ...initial,
                    rows: [next],
                    snoozed: [{ ...first, until: '2027-01-02', revision: 2 }],
                    note: expanded ? initial.note : { number: 43, body: 'Review cover' },
                },
            };
        });
    const { container } = render(<Schedule />);
    await vi.waitFor(() => expect(container.querySelector('output')?.textContent).toBe('Quote'));
    container.querySelector('button')!.click();
    await vi.waitFor(() => expect(container.querySelector('output')?.textContent).toBe('Review cover'));
});
