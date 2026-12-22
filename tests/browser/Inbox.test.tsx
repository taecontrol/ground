import { usePage } from '@inertiajs/react';
import { page, userEvent } from 'vite-plus/test/browser';
import { Inbox } from '@/components/inbox/Inbox';
import type { Inbox as InboxData } from '@/components/inbox/useInbox';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { useInbox } from '@/components/inbox/useInbox';
import { send } from '@/lib/api';
import { remember } from '@/lib/seen';
import type { SharedProps } from '@/types';
import { render, renderPage } from './render';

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

function Waiting() {
    const { provisional } = usePage<SharedProps>().props;
    const { data, act, retry } = useInbox(1, undefined, provisional);
    return (
        <>
            <button type="button" onClick={() => act('clear')} />
            <button type="button" onClick={retry} />
            <output>{data?.rows.map((row) => row.number).join()}</output>
        </>
    );
}

test.each([
    ['handling a request', 0],
    ['replying to a request', 1],
])('%s while the screen waits reads the list again', async (_, button) => {
    const row = { number: 42, revision: 1, until: null };
    const inbox = { person: 1, today: '2027-01-01', snoozed: [], note: null };
    remember('/inbox', { ...inbox, rows: [row, { ...row, number: 43 }] });
    vi.mocked(send)
        .mockReset()
        .mockResolvedValue({ ok: true, status: 200, body: { ...inbox, rows: [{ ...row, number: 43 }] } });
    const { container, opened } = renderPage(<Waiting />, '/', { provisional: true });
    await opened;
    expect(container.querySelector('output')?.textContent).toBe('42,43');
    expect(send).not.toHaveBeenCalled();
    container.querySelectorAll('button')[button].click();
    await vi.waitFor(() => expect(container.querySelector('output')?.textContent).toBe('43'));
});

test('returning a snoozed request on a phone focuses its row when the list reappears', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const row = {
        number: 42,
        revision: 1,
        until: '2027-01-02',
        sender: { id: 1, name: 'Ana', kind: 'person' },
        title: 'Quote',
        space: 'Printing',
    };
    const inbox = { person: 1, today: '2027-01-01', note: null };
    const later = { ...inbox, rows: [], snoozed: [row] };
    const current = { ...inbox, rows: [{ ...row, revision: 2, until: null }], snoozed: [] };
    let returned = false;
    vi.mocked(send).mockImplementation(async (method) => {
        if (method === 'put') returned = true;
        return { ok: true, status: 200, body: returned ? current : later };
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    const button = async (label: string) => {
        const find = () => Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes(label));
        await vi.waitFor(() => expect(find()).toBeDefined());
        return find()!;
    };
    (await button('Snoozed')).click();
    (await button('Quote')).click();
    const restore = await button('Return to inbox');
    const focusWhenVisible = new Promise<Element | null>((resolve) => {
        const observer = new MutationObserver(() => {
            if (!container.querySelector('header h1')) return;
            observer.disconnect();
            resolve(document.activeElement);
        });
        observer.observe(container, { subtree: true, childList: true });
    });
    restore.focus();
    restore.click();
    const focus = await focusWhenVisible;
    expect(focus?.tagName).toBe('BUTTON');
    expect(focus).toBe(container.querySelector('li button'));
});

test('a draft belongs to one request and a new proposal needs an explicit confirmation', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1440, 900);
    const first = {
        number: 42,
        title: 'Quote',
        sender: { id: 2, name: 'Faro', kind: 'agent' },
        revision: 1,
        start_revision: 1,
        explicit: true,
        message: 'Can we send it?',
        proposal: 'Send for $500',
    };
    const next = { ...first, number: 43, message: 'Print this?', proposal: null };
    let changed = false;
    const posts: unknown[] = [];
    vi.mocked(send).mockImplementation(async (method, path, data) => {
        const number = path.includes('number=43') ? 43 : 42;
        if (method === 'post') {
            posts.push(data);
            return { ok: true, status: 204, body: null };
        }
        const rows = [changed ? { ...first, revision: 2, proposal: 'Send for $800' } : first, next];
        return {
            ok: true,
            status: 200,
            body: {
                person: 1,
                today: '2027-01-01',
                snoozed: [],
                rows: posts.length ? [next] : rows,
                note: {
                    number,
                    can_write: true,
                    origin: { name: 'Ana', kind: 'person' },
                    text_version: 4,
                    body: '',
                    tags: [],
                    citations: [],
                    card: { version: 0, value: null },
                },
            },
        };
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    async function click(label: string) {
        const button = () =>
            Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes(label));
        await vi.waitFor(() => expect(button()).toBeDefined());
        button()!.click();
    }
    await click('Reply to Faro');
    await page.getByLabelText('Your reply').fill('Yes');
    await click('Print this?');
    await click('Reply to Faro');
    await vi.waitFor(() => expect(container.querySelector('textarea')?.value).toBe(''));
    changed = true;
    await click('Can we send it?');
    await click('Yes');
    await vi.waitFor(() => expect(container.querySelector('del')?.textContent).toBe('$500'));
    expect(container.querySelector('ins')?.textContent).toBe('$800');
    container
        .querySelector('textarea')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(posts).toEqual([]);
    await click('Reply to the new proposal');
    await vi.waitFor(() =>
        expect(posts).toEqual([
            { person: 1, revision: 2, text_version: 4, card_version: 0, proposal: 'Send for $800', reply: 'Yes' },
        ]),
    );
});

test('a reply saved just before going offline is confirmed from history when the request disappears', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1440, 900);
    const row = {
        number: 74,
        revision: 3,
        start_revision: 1,
        sender: { id: 2, kind: 'agent', name: 'Faro' },
        explicit: true,
        message: 'Send?',
        proposal: null,
        title: 'Quote',
    };
    const note = {
        number: 74,
        can_write: true,
        text_version: 2,
        card: { version: 0, value: null },
        origin: row.sender,
        body: '',
        tags: [],
        citations: [],
    };
    const log = {
        recipient: 1,
        author: 1,
        action: 'replied',
        reply_to_revision: 3,
        reply: 'Go ahead',
        text_version: 2,
        card_version: 0,
    };
    let offline = false;
    let posted = 0;
    vi.mocked(send).mockImplementation(async (method, path) => {
        if (method === 'post') {
            posted++;
            offline = true;
        }
        if (offline) return { ok: false, status: 0, body: null };
        const body = path.endsWith('/versions')
            ? { person: 1, requests: [log] }
            : { person: 1, today: '2027-01-01', rows: posted ? [] : [row], snoozed: [], note: posted ? null : note };
        return { ok: true, status: 200, body };
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    await page.getByRole('button', { name: 'Reply to Faro…' }).click();
    await page.getByLabelText('Your reply').fill('Go ahead');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await vi.waitFor(() => expect(container.textContent).toContain('couldn’t confirm'));
    offline = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.textContent).toContain('You replied'));
    expect(posted).toBe(1);
});

function printing(number: number) {
    const author = { id: 2, name: 'Li', kind: 'person', client: 'web' };
    const row = { number, space: 'Printing', title: 'Quote', sender: author, revision: 1, until: null };
    const note = {
        number: row.number,
        space: 'print',
        title: row.title,
        origin: author,
        by: author,
        at: '2027-01-01T12:00:00Z',
        can_write: true,
        text_version: 1,
        body: 'For 500 copies',
        tags: [],
        citations: [],
        card: { version: 1, value: { state: 1, assignee: author, due: null, external_reference: null } },
        states: [
            { id: 1, en: 'To do', es: 'Por hacer', category: 'pending' as const },
            { id: 2, en: 'Doing', es: 'En curso', category: 'in_progress' as const },
        ],
        assignees: [],
    };
    return { row, note };
}

test('the same Inbox row keeps the question when someone else takes the card', async () => {
    const { row, note } = printing(305);
    const question = { ...row, explicit: true, message: 'Approve the price?' };
    const ana = { id: 1, name: 'Ana', kind: 'person' };
    let assigned = true;
    vi.mocked(send).mockImplementation(async () => {
        const version = assigned ? 1 : 2;
        const value = { ...note.card.value, assignee: assigned ? ana : note.card.value.assignee };
        return {
            ok: true,
            status: 200,
            body: {
                person: ana.id,
                today: '2027-01-01',
                rows: [{ ...question, assigned, revision: version }],
                snoozed: [],
                note: { ...note, card: { version, value } },
            },
        };
    });
    const { container } = renderPage(<Inbox person={ana.id}>{null}</Inbox>, '/');
    const rows = () => container.querySelectorAll('li');
    await vi.waitFor(() => expect(rows()[0]?.textContent).toContain('Assigned to you'));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain(question.message);

    assigned = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(rows()[0].textContent).not.toContain('Assigned to you'));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain(question.message);
});

test('Escape leaves the title or body, then returns to the list from the phone detail', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const { row, note } = printing(302);
    vi.mocked(send).mockResolvedValue({
        ok: true,
        status: 200,
        body: { person: 1, today: '2027-01-01', rows: [row], snoozed: [], note },
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    await page.getByRole('button', { name: /Quote/ }).click();
    await vi.waitFor(() => expect(container.querySelector('article textarea')).toBeTruthy());
    const title = container.querySelector<HTMLTextAreaElement>('article textarea')!;
    title.focus();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement?.closest('article')).toBeTruthy();
    const header = document.activeElement;
    expect(header).not.toBe(title);
    const body = page.getByRole('textbox', { name: 'Note text' });
    await body.click();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement === header).toBe(true);
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(container.querySelector('h1')?.textContent).toBe('Inbox'));
    expect(document.activeElement?.textContent).toContain('Quote');
});

test('retrying a lost text save also applies the state chosen while offline, in order', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1440, 900);
    const { row, note } = printing(301);
    const retryResponse = Promise.withResolvers<void>();
    const changes: unknown[] = [];
    const attempts: unknown[] = [];
    vi.mocked(send).mockImplementation(async (method, path, data) => {
        if (method === 'put' && path.endsWith('/card')) {
            changes.push([note.text_version, data]);
            note.card = { version: 2, value: { ...note.card.value, state: 2 } };
            return { ok: true, status: 200, body: { current: note.card, states: note.states } };
        }
        if (method === 'put') {
            attempts.push(data);
            if (attempts.length === 1) return { ok: false, status: 0, body: null };
            await retryResponse.promise;
            note.title = row.title = 'Approved quote';
            note.text_version = 2;
            return { ok: true, status: 200, body: { ...note, also_changed_by: [] } };
        }
        return {
            ok: true,
            status: 200,
            body: { person: 1, today: '2027-01-01', rows: [{ ...row }], snoozed: [], note: { ...note } },
        };
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    const title = () => container.querySelector<HTMLTextAreaElement>('article textarea');
    await vi.waitFor(() => expect(title()?.value).toBe('Quote'));
    title()!.setRangeText('Approved quote', 0, 5);
    title()!.dispatchEvent(new Event('input', { bubbles: true }));
    const retry = () => container.querySelector<HTMLButtonElement>('article [role=alert] button');
    await vi.waitFor(() => expect(retry()).toBeTruthy(), { timeout: 3000 });
    expect(title()?.value).toBe('Approved quote');
    await page.getByRole('button', { name: /State, To do/ }).click();
    await page.getByRole('menuitem', { name: /^In progress\s*Doing$/ }).click();
    expect(changes).toEqual([]);
    const button = retry()!;
    button.click();
    await new Promise(requestAnimationFrame);
    expect(retry() === button).toBe(true);
    button.click();
    expect(attempts).toHaveLength(2);
    retryResponse.resolve();
    await vi.waitFor(() =>
        expect(changes).toEqual([[2, expect.objectContaining({ change: { kind: 'state', state: 2 } })]]),
    );
    await vi.waitFor(() => expect(container.querySelector('li')?.textContent).toContain('Approved quote'));
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(attempts[0]).toMatchObject({ title: 'Approved quote', body: note.body, seen_text: 1 });
    note.can_write = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(title()).toBeNull());
    expect(container.querySelector('article h2')?.textContent).toBe('Approved quote');
});

test('losing write access leaves a copy of the local draft beside the readable note', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1440, 900);
    const { row, note } = printing(303);
    vi.mocked(send).mockImplementation(async (method) => {
        if (method === 'put') {
            note.can_write = false;
            return { ok: false, status: 403, body: null };
        }
        return {
            ok: true,
            status: 200,
            body: { person: 1, today: '2027-01-01', rows: [row], snoozed: [], note: { ...note } },
        };
    });
    const { container } = renderPage(<Inbox person={1}>{null}</Inbox>, '/');
    await vi.waitFor(() => expect(container.querySelector('article textarea')).toBeTruthy());
    const title = container.querySelector<HTMLTextAreaElement>('article textarea')!;
    title.setRangeText('My unsaved quote', 0, 5);
    title.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector('article [role=alert]')).toBeTruthy(), { timeout: 3000 });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(container.querySelector('article h2')?.textContent).toBe('Quote'));
    expect(container.querySelector('article textarea')).toBeNull();
    expect(container.querySelector('article')?.textContent).toContain('My unsaved quote');
});

test('Inbox renders initial page data without an immediate fetch and refreshes on visibility change', async () => {
    vi.mocked(send).mockClear();
    const { row, note } = printing(304);
    const initial: InboxData = {
        person: 1,
        today: '2027-01-01',
        rows: [
            {
                ...row,
                due: null,
                start_revision: 1,
                assigned: false,
                explicit: true,
                message: null,
                proposal: null,
                conversation_url: null,
                sender: { id: row.sender.id, name: row.sender.name, kind: 'person' },
            },
        ],
        snoozed: [],
        note: {
            ...note,
            origin: { ...note.origin, kind: 'person' },
            by: { ...note.by, kind: 'person' },
            card: {
                version: 1,
                value: {
                    state: 1,
                    assignee: { id: note.origin.id, name: note.origin.name, kind: 'person' },
                    due: null,
                    external_reference: null,
                },
            },
            state: note.states[0],
        },
    };
    const { container, show } = renderPage(
        <Inbox person={1} initial={initial}>
            {null}
        </Inbox>,
        '/',
    );
    expect(container.textContent).toContain('Quote');
    expect(send).not.toHaveBeenCalled();
    show(
        <Inbox key="returned" person={1}>
            {null}
        </Inbox>,
    );
    expect(container.textContent).toContain('Quote');
    expect(send).not.toHaveBeenCalled();
    vi.mocked(send).mockResolvedValue({
        ok: true,
        status: 200,
        body: { person: 1, today: '2027-01-01', rows: [], snoozed: [], note: null },
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
});

test('on a computer an address selects its request and leaves the list address', async () => {
    await page.viewport(1200, 800);
    const { row, note } = printing(306);
    const asked = { ...row, number: 307, message: 'Approve the second price?' };
    vi.mocked(send).mockImplementation(async (_, path) => ({
        ok: true,
        status: 200,
        body: {
            person: 1,
            today: '2027-01-01',
            rows: [row, asked],
            snoozed: [],
            note: { ...note, number: path.includes('307') ? 307 : row.number, can_write: false },
        },
    }));
    window.history.pushState(window.history.state ?? {}, '', '/?note=307');
    const { container, opened } = renderPage(<Inbox person={1}>{null}</Inbox>, '/?note=307');
    await opened;
    await vi.waitFor(() =>
        expect(container.querySelector('[aria-current]')?.textContent).toContain('Approve the second price?'),
    );
    await vi.waitFor(() => expect(window.location.search).toBe(''));
    expect(container.querySelector('[aria-current]')?.textContent).toContain('Approve the second price?');
});
