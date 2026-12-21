import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { NoteHistory } from '@/components/notes/NoteHistory';
import { LocaleProvider } from '@/i18n/locale';
import { send } from '@/lib/api';
import type { ShownNote } from '@/types';

vi.mock('@/lib/api', () => ({ send: vi.fn() }));

test('card history opens first and switching to versions compares the previous text', async () => {
    const by = { name: 'Ana Sol', kind: 'person', client: 'web' } as const;
    const at = '2026-12-01T10:00:00Z';
    const current = { title: 'Delivery', body: 'Monthly', tags: [], by, at, text_version: 2, citations: [] };
    const earlier = { ...current, text_version: 1, body: 'Weekly' };
    const value = {
        state: 1,
        assignee: { id: 2, name: 'Scout', kind: 'agent' as const },
        due: null,
        external_reference: null,
    };
    const history = {
        current,
        earlier: [{ by, at, text_version: 1 }],
        states: [{ id: 1, en: 'Doing', es: 'En curso', category: 'in_progress' as const }],
        cards: [
            { version: 1, by, at, value },
            { version: 2, by, at, value: { ...value, external_reference: 'order-42' } },
        ],
    };
    vi.mocked(send)
        .mockResolvedValueOnce({ ok: true, status: 200, body: history })
        .mockResolvedValueOnce({ ok: true, status: 200, body: earlier });
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
        const note: ShownNote = {
            inbox: null,
            ...current,
            number: 12,
            space: 'operations',
            can_write: true,
            origin: by,
            created_at: at,
            card: history.cards[1],
            states: history.states,
            assignees: [value.assignee],
            assignee_has_access: true,
            trashed: null,
            files: [],
            removed_files: [],
            cited_by: [],
        };
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <NoteHistory cards note={note} onClose={() => {}} />
                </LocaleProvider>,
            ),
        );
        await expect.poll(() => container.innerText).toContain('Set the reference to order-42');
        expect(container.innerText).toContain('Scout Agent');
        expect(vi.mocked(send).mock.calls.map(([, url]) => url)).toEqual(['/notes/12/versions']);
        const toggle = container.querySelector<HTMLButtonElement>('header button:last-child')!;
        flushSync(() => toggle.click());
        await expect.poll(() => container.innerText).toContain('Weekly');
        expect(container.innerText).toContain('Monthly');
        flushSync(() => toggle.click());
        expect(container.innerText).toContain('Set the reference to order-42');
    } finally {
        root.unmount();
        container.remove();
    }
});
