import * as api from '@/lib/api';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { Directory } from '@/components/people/Directory';
import { LocaleProvider } from '@/i18n/locale';
import type { Listing } from '@/types';

vi.mock('@/lib/api', { spy: true });

test("an admin can open the agent from an owner found by email without seeing the agent's grants", async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const listing: Listing = {
        alone: false,
        only_admin: true,
        is_admin: true,
        links: [],
        former: [],
        spaces: [],
        people: [
            { id: 1, name: 'Ana', email: 'ana@acme.example', is_admin: true, is_you: true },
            { id: 2, name: 'Li Wei', email: 'li@acme.example', is_admin: false, is_you: false },
        ],
        agents: [{ id: 3, name: 'Atlas', owner_id: 2, paused: true, blocked: true, grants: null }],
    };
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <Directory listing={listing} viewer={1} community="Acme" />
                </LocaleProvider>,
            ),
        );
        const search = container.querySelector('input')!;
        flushSync(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'li@acme.example');
            search.dispatchEvent(new Event('input', { bubbles: true }));
        });
        flushSync(() => {
            search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });
        await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Li Wei');
        const owned = [...container.querySelectorAll<HTMLButtonElement>('section[aria-label="Li Wei"] button')].find(
            (b) => b.textContent?.includes('Atlas'),
        )!;
        owned.focus();
        flushSync(() => owned.click());
        const profile = container.querySelector('section[aria-label="Atlas"]');
        expect(profile).toBeTruthy();
        await expect.poll(() => document.activeElement === profile).toBe(true);
        expect(profile?.textContent).toContain('Li Wei paused this agent.');
        expect(profile?.textContent).toContain('Unblock');
        expect(profile?.querySelector('select')).toBeNull();
    } finally {
        root.unmount();
        container.remove();
    }
});

test('a rename appears immediately and a rejected change keeps the draft for retry', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
    const request = vi.mocked(api.change).mockReturnValueOnce(reply.promise);
    try {
        const listing: Listing = {
            alone: true,
            only_admin: true,
            is_admin: true,
            links: [],
            former: [],
            spaces: [],
            people: [{ id: 1, name: 'Li Wei', email: 'li@acme.example', is_admin: true, is_you: true }],
            agents: [{ id: 2, name: 'Atlas', owner_id: 1, paused: false, blocked: false, grants: [] }],
        };
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <Directory listing={listing} viewer={1} community="Acme" />
                </LocaleProvider>,
            ),
        );
        const click = (text: string) =>
            flushSync(() =>
                [...container.querySelectorAll('button')].find((button) => button.textContent?.includes(text))!.click(),
            );
        click('Atlas');
        click('Rename');
        const field = () => container.querySelector<HTMLInputElement>('dialog input');
        flushSync(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'Faro');
            field()!.dispatchEvent(new Event('input', { bubbles: true }));
        });
        click('Save');
        expect(container.querySelector('section[aria-label="Faro"]')).toBeTruthy();
        reply.resolve({ ok: false, status: 503, body: null, problem: 'actionFailed' });
        await expect.poll(() => field()?.value).toBe('Faro');
        expect(container.querySelector('dialog [role=alert]')).toBeTruthy();
        expect(container.querySelector('section[aria-label="Atlas"]')).toBeTruthy();
    } finally {
        request.mockRestore();
        root.unmount();
        container.remove();
    }
});

test('agent actions keep focus on the control or return it to the list after deletion', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const request = vi.mocked(api.change);
    try {
        const listing: Listing = {
            alone: true,
            only_admin: true,
            is_admin: true,
            links: [],
            former: [],
            spaces: [{ id: 's', name: 'Sales', on_list: true, purpose: null, visibility: 'open' }],
            people: [{ id: 1, name: 'Li Wei', email: 'li@acme.example', is_admin: true, is_you: true }],
            agents: [{ id: 2, name: 'Atlas', owner_id: 1, paused: false, blocked: false, grants: [] }],
        };
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <Directory listing={listing} viewer={1} community="Acme" />
                </LocaleProvider>,
            ),
        );
        const button = (text: string) =>
            [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
        flushSync(() => button('Atlas').click());
        await new Promise(requestAnimationFrame);
        const select = container.querySelector('select')!;
        for (const control of [select, button('Pause')]) {
            const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
            request.mockReturnValueOnce(reply.promise);
            control.focus();
            flushSync(() => {
                if (control instanceof HTMLSelectElement) {
                    control.value = 'read';
                    control.dispatchEvent(new Event('change', { bubbles: true }));
                } else control.click();
            });
            expect.soft(document.activeElement === control).toBe(true);
            reply.resolve({ ok: true, status: 204, body: null, problem: null });
            await expect.poll(() => control.getAttribute('aria-busy')).not.toBe('true');
            expect.soft(document.activeElement === control).toBe(true);
        }
        const deletion = Promise.withResolvers<Awaited<ReturnType<typeof api.change>>>();
        request.mockReturnValueOnce(deletion.promise);
        flushSync(() => button('Delete agent').click());
        const confirm = [...container.querySelectorAll<HTMLButtonElement>('dialog button')].find(
            (b) => b.textContent === 'Delete agent',
        )!;
        confirm.focus();
        flushSync(() => confirm.click());
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <Directory listing={{ ...listing, agents: [] }} viewer={1} community="Acme" />
                </LocaleProvider>,
            ),
        );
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
    } finally {
        request.mockReset();
        root.unmount();
        container.remove();
    }
});
