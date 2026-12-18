import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vite-plus/test';
import { Directory } from '@/components/people/Directory';
import { LocaleProvider } from '@/i18n/locale';
import type { Listing } from '@/types';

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
        await expect.poll(() => container.querySelector('section[aria-label="Li Wei"]')).toBeTruthy();
        const owned = [...container.querySelectorAll<HTMLButtonElement>('section[aria-label="Li Wei"] button')].find(
            (b) => b.textContent?.includes('Atlas'),
        )!;
        flushSync(() => owned.click());
        const profile = container.querySelector('section[aria-label="Atlas"]');
        expect(profile).toBeTruthy();
        expect(profile?.textContent).toContain('Li Wei paused this agent.');
        expect(profile?.textContent).toContain('Unblock');
        expect(profile?.querySelector('select')).toBeNull();
    } finally {
        root.unmount();
        container.remove();
    }
});
