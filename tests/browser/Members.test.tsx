import '../../resources/css/app.css';
import * as api from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { flushSync } from 'react-dom';
import { beforeAll, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser';
import { Directory } from '@/components/people/Directory';
import { InviteDialog } from '@/components/people/Invite';
import { enter, render } from './render';
import type { Listing } from '@/types';

vi.mock('@/lib/api', { spy: true });
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn() }));
vi.mock('@inertiajs/react', async (original) => ({
    ...(await original<typeof import('@inertiajs/react')>()),
    usePage: () => ({
        url: '/people',
        props: {
            agent_setup: {
                instructions: 'Search the ground MCP server.',
                config: 'Codex tool rules',
                edit: 'edit_note',
                update: 'update_card',
                delete: 'delete_note',
            },
        },
    }),
}));

beforeAll(() => page.viewport(1200, 800));

const listing: Listing = {
    alone: true,
    only_admin: true,
    is_admin: true,
    links: [],
    former: [],
    spaces: [{ id: 's', name: 'Sales', on_list: true, purpose: null, visibility: 'open' }],
    people: [{ id: 1, name: 'Li Wei', email: 'li@acme.example', is_admin: true, is_you: true }],
    agents: [
        {
            id: 2,
            name: 'Atlas',
            owner_id: 1,
            webhook: null,
            paused: false,
            blocked: false,
            grants: [],
            connections: [],
        },
    ],
};

function directory(members = listing) {
    const { container, show } = render(<Directory listing={members} viewer={1} community="Acme" />);
    const button = (text: string) =>
        [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
    const click = (text: string) => flushSync(() => button(text).click());
    return { container, show, button, click };
}

test("an admin can open the agent from an owner found by email without seeing the agent's grants", async () => {
    const { container } = directory({
        ...listing,
        alone: false,
        people: [
            { id: 1, name: 'Ana', email: 'ana@acme.example', is_admin: true, is_you: true },
            { id: 2, name: 'Li Wei', email: 'li@acme.example', is_admin: false, is_you: false },
        ],
        agents: [
            {
                id: 3,
                name: 'Atlas',
                owner_id: 2,
                webhook: null,
                paused: true,
                blocked: true,
                grants: null,
                connections: null,
            },
        ],
    });
    const search = container.querySelector('input')!;
    enter(search, 'li@acme.example');
    flushSync(() => {
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Li Wei');
    const owned = [...container.querySelectorAll<HTMLButtonElement>('section[aria-label="Li Wei"] button')].find((b) =>
        b.textContent?.includes('Atlas'),
    )!;
    owned.focus();
    flushSync(() => owned.click());
    const profile = container.querySelector('section[aria-label="Atlas"]');
    expect(profile).toBeTruthy();
    await expect.poll(() => document.activeElement === profile).toBe(true);
    expect(profile?.textContent).toContain('Li Wei paused this agent.');
    expect(profile?.textContent).toContain('Unblock');
    expect(profile?.textContent).not.toContain('Space access');
    expect(profile?.querySelector('[role=toolbar]')).toBeNull();
    expect(profile?.textContent).not.toContain('Use Ground in new sessions');
});

test('a rename appears immediately and a rejected change keeps the draft for retry', async () => {
    const { container, click } = directory();
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
    const request = vi.mocked(api.change).mockReturnValueOnce(reply.promise);
    onTestFinished(() => request.mockRestore());
    click('Atlas');
    click('Rename');
    const field = () => container.querySelector<HTMLInputElement>('dialog input');
    enter(field()!, 'Faro');
    click('Save');
    expect(container.querySelector('section[aria-label="Faro"]')).toBeTruthy();
    reply.resolve({ ok: false, status: 503, body: null, problem: 'actionFailed' });
    await expect.poll(() => field()?.value).toBe('Faro');
    expect(container.querySelector('dialog [role=alert]')).toBeTruthy();
    expect(container.querySelector('section[aria-label="Atlas"]')).toBeTruthy();
});

function permission(container: HTMLElement, name: string) {
    return container.querySelector<HTMLButtonElement>(`[role=toolbar] button[aria-label="${name}"]`)!;
}

test('moving focus does not change access and a rejected choice restores the confirmed grant', async () => {
    const { container, click } = directory();
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
    const request = vi.mocked(api.change).mockReturnValueOnce(reply.promise);
    onTestFinished(() => request.mockRestore());
    click('Atlas');
    await new Promise(requestAnimationFrame);
    const none = permission(container, 'No access');
    const write = permission(container, 'Write');
    none.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(write);
    expect(none.getAttribute('aria-pressed')).toBe('true');
    expect(request).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(write.getAttribute('aria-pressed')).toBe('true');
    expect(write.getAttribute('aria-busy')).toBe('true');
    flushSync(() => permission(container, 'Read').click());
    expect(request).toHaveBeenCalledExactlyOnceWith('put', '/spaces/s/agents/2', { access: 'write' });
    reply.resolve({ ok: false, status: 403, body: null, problem: 'actionFailed' });
    await expect.poll(() => none.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[role=alert]')).toBeTruthy();
    expect(write.getAttribute('aria-busy')).toBe('false');
});

test('an owner outside an open Space can revoke retained read access without a write option', () => {
    const { container, click } = directory({
        ...listing,
        spaces: [{ ...listing.spaces[0], on_list: false }],
        agents: [{ ...listing.agents[0], grants: [{ space_id: 's', access: 'read' }] }],
    });
    const request = vi.mocked(api.change).mockResolvedValueOnce({ ok: true, status: 204, body: null, problem: null });
    onTestFinished(() => request.mockRestore());
    click('Atlas');
    expect(permission(container, 'Read').getAttribute('aria-pressed')).toBe('true');
    expect(permission(container, 'Write')).toBeNull();
    const revoke = permission(container, 'No access');
    flushSync(() => revoke.click());
    expect(revoke.getAttribute('aria-pressed')).toBe('true');
    expect(request).toHaveBeenCalledExactlyOnceWith('delete', '/spaces/s/agents/2', undefined);
});

test('agent actions keep focus on the control or return it to the list after deletion', async () => {
    const { container, show, button, click } = directory();
    const request = vi.mocked(api.change);
    onTestFinished(() => request.mockRestore());
    click('Atlas');
    await new Promise(requestAnimationFrame);
    const read = permission(container, 'Read');
    for (const control of [read, button('Pause')]) {
        const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
        request.mockReturnValueOnce(reply.promise);
        control.focus();
        flushSync(() => control.click());
        expect(control.getAttribute('aria-busy')).toBe('true');
        expect.soft(document.activeElement).toBe(control);
        if (control === read) {
            const agents = [{ ...listing.agents[0], grants: [{ space_id: 's', access: 'read' as const }] }];
            show(<Directory listing={{ ...listing, agents }} viewer={1} community="Acme" />);
        }
        reply.resolve({ ok: true, status: 204, body: null, problem: null });
        await expect.poll(() => control.getAttribute('aria-busy')).not.toBe('true');
        expect.soft(document.activeElement).toBe(control);
        expect(read.getAttribute('aria-pressed')).toBe('true');
    }
    const deletion = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
    request.mockReturnValueOnce(deletion.promise);
    click('Delete agent');
    const confirm = [...container.querySelectorAll<HTMLButtonElement>('dialog button')].find(
        (b) => b.textContent === 'Delete agent',
    )!;
    confirm.focus();
    flushSync(() => confirm.click());

    show(<Directory listing={{ ...listing, agents: [] }} viewer={1} community="Acme" />);
    const focusAtClose = new Promise<Element | null>((resolve) => {
        const observer = new MutationObserver(() => {
            if (!confirm.isConnected) {
                observer.disconnect();
                resolve(document.activeElement);
            }
        });
        observer.observe(container, { childList: true, subtree: true });
    });
    deletion.resolve({ ok: true, status: 204, body: null, problem: null });
    expect(await focusAtClose).toBe(button('Li Wei'));
    expect(request).toHaveBeenCalledTimes(3);
});

test('the invitation keeps Done followed by Copy on the same row after copying', async () => {
    const link = { url: 'https://acme.example/invite#example', expires_at: '2026-12-27T12:00:00Z' };
    render(<InviteDialog link={link} onClose={vi.fn()} />);
    const done = page.getByRole('button', { name: 'Done' }).element() as HTMLButtonElement;
    const copy = page.getByRole('button', { name: 'Copy link' }).element();
    function checkRow() {
        const left = done.getBoundingClientRect();
        const right = copy.getBoundingClientRect();
        expect(left.top).toBe(right.top);
        expect(left.right).toBeLessThan(right.left);
    }
    checkRow();
    done.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(copy);
    vi.mocked(copyText).mockResolvedValueOnce(true);
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    checkRow();
});

test('client instructions and optional Codex approvals copy separately', async () => {
    const { container, click } = directory();
    const clipboard = vi.mocked(copyText).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    click('Atlas');
    click('Use Ground in new sessions');
    const dialog = container.querySelector('dialog')!;
    expect(dialog.textContent).toContain('AGENTS.md');
    flushSync(() => dialog.querySelector<HTMLButtonElement>('#claude')!.click());
    expect(dialog.textContent).toContain('CLAUDE.md');
    expect(dialog.textContent).not.toContain('config.toml');
    click('Copy instructions');
    await expect.poll(() => dialog.querySelector('[role=alert]')).toBeTruthy();
    expect(window.getSelection()?.toString()).toBe('Search the ground MCP server.');
    flushSync(() => dialog.querySelector<HTMLButtonElement>('#codex')!.click());
    click('Let Codex edit without asking');
    expect(dialog.textContent).toContain('delete_note');
    click('Copy lines');
    await expect.poll(() => dialog.textContent).toContain('Copied');
    expect(clipboard.mock.calls.map(([text]) => text)).toEqual(['Search the ground MCP server.', 'Codex tool rules']);
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Back"]')!.click());
    expect(dialog.textContent).toContain('AGENTS.md');
});

test('the owner can copy the signing key before closing the dialog and the key disappears on close', async () => {
    const { container, click, button } = directory();
    const change = vi.mocked(api.change);
    onTestFinished(() => change.mockRestore());
    change
        .mockResolvedValueOnce({ ok: false, status: 422, body: null, problem: 'actionFailed' })
        .mockResolvedValueOnce({
            ok: true,
            status: 200,
            body: { id: 'registration', domain: 'hooks.example.org', key: 'test-signing-key' },
            problem: null,
        });
    click('Atlas');
    click('Add webhook');
    const field = container.querySelector<HTMLInputElement>('dialog input')!;
    enter(field, 'http://hooks.example.org');
    flushSync(() => container.querySelector<HTMLButtonElement>('dialog button:not([aria-label]):last-child')?.click());
    await expect.poll(() => field.getAttribute('aria-invalid')).toBe('true');
    expect(field.value).toBe('http://hooks.example.org');
    enter(field, 'https://hooks.example.org/events');
    flushSync(() => container.querySelector<HTMLButtonElement>('dialog button:not([aria-label]):last-child')?.click());
    await expect.poll(() => container.querySelector('dialog code')?.textContent).toBe('test-signing-key');
    expect(change).toHaveBeenLastCalledWith('post', '/members/2/webhook', { url: 'https://hooks.example.org/events' }, [
        'listing',
    ]);
    const copy = button('Copy key');
    const done = button('Done');
    expect(copy.getBoundingClientRect().top).toBe(done.getBoundingClientRect().top);
    expect(copy.getBoundingClientRect().left).toBeGreaterThan(done.getBoundingClientRect().right);
    container.querySelector('dialog')!.style.width = '280px';
    copy.style.fontSize = done.style.fontSize = '28px';
    expect(copy.getBoundingClientRect().top).toBeGreaterThan(done.getBoundingClientRect().bottom);
    vi.mocked(copyText).mockResolvedValueOnce(true);
    click('Copy key');
    await expect.poll(() => container.textContent).toContain('Copied');
    expect(copyText).toHaveBeenCalledWith('test-signing-key', container.querySelector('dialog code'));
    click('Done');
    expect(container.textContent).not.toContain('test-signing-key');
});

test('a lost registration response shows the confirmed destination and key recovery', async () => {
    const { container, show, click } = directory();
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
    const change = vi.mocked(api.change).mockReturnValueOnce(reply.promise);
    onTestFinished(() => change.mockRestore());
    click('Atlas');
    click('Add webhook');
    enter(container.querySelector<HTMLInputElement>('dialog input')!, 'https://hooks.example.org/private');
    flushSync(() => container.querySelector<HTMLButtonElement>('dialog button:not([aria-label]):last-child')!.click());
    const saved = {
        ...listing,
        agents: listing.agents.map((agent) => ({
            ...agent,
            webhook: { id: 'registered', domain: 'hooks.example.org' },
        })),
    };
    show(<Directory listing={saved} viewer={1} community="Acme" />);
    reply.resolve({ ok: false, status: 0, body: null, problem: 'unanswered' });
    await expect.poll(() => container.querySelector('dialog')?.textContent).toContain('hooks.example.org');
    expect(container.querySelector('dialog input')).toBeNull();
    expect(container.querySelector('dialog')?.textContent).toContain('remove the webhook and create it again');
    expect(container.querySelector('dialog code')).toBeNull();
});

test('closing the key leaves a reload warning instead of a stale registration action when the read fails', async () => {
    const { container, click } = directory();
    const change = vi.mocked(api.change).mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { id: 'registered', domain: 'hooks.example.org', key: 'test-signing-key' },
        problem: 'unconfirmed',
    });
    onTestFinished(() => change.mockRestore());
    click('Atlas');
    click('Add webhook');
    enter(container.querySelector<HTMLInputElement>('dialog input')!, 'https://hooks.example.org/private');
    flushSync(() => container.querySelector<HTMLButtonElement>('dialog button:not([aria-label]):last-child')!.click());
    await expect.poll(() => container.querySelector('dialog code')?.textContent).toBe('test-signing-key');
    click('Done');
    expect(container.textContent).not.toContain('test-signing-key');
    expect(container.textContent).toContain('Reload the page');
    expect(container.textContent).not.toContain('Add webhook');
});
