import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { Passkeys } from '@/components/passkeys/Passkeys';
import { LocaleProvider } from '@/i18n/locale';
import * as api from '@/lib/api';
import { getPasskey } from '@/lib/passkeys';
import type { Keyring } from '@/types';

vi.mock('@/lib/api', { spy: true });
vi.mock('@/lib/passkeys', { spy: true });

const key = { id: 7, name: 'Laptop', created_at: '2026-12-01T10:00:00Z', last_used_at: null };
const ring: Keyring = { passkeys: [key], link: null };
const lost = { ok: false, status: 0, body: null };
const refresh = vi.mocked(api.refresh);
const send = vi.mocked(api.send);

afterEach(() => vi.resetAllMocks());

function account(initial = ring) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    refresh.mockResolvedValue(initial);
    flushSync(() =>
        root.render(
            <LocaleProvider initial="en">
                <Passkeys {...initial} reload={['passkeys', 'link', 'history']} />
            </LocaleProvider>,
        ),
    );
    const field = () => container.querySelector<HTMLInputElement>('input');
    return {
        field,
        alert: () => container.querySelector('[role=alert]'),
        click: (label: string) => {
            const button = [...container.querySelectorAll('button')].find(
                (item) => (item.ariaLabel ?? item.textContent) === label,
            )!;
            flushSync(() => button.click());
            return button;
        },
        type: (name: string) =>
            flushSync(() => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), name);
                field()!.dispatchEvent(new Event('input', { bubbles: true }));
            }),
        [Symbol.dispose]() {
            root.unmount();
            container.remove();
        },
    };
}

test('a failed rename keeps the draft until the account confirms the new name', async () => {
    using view = account();
    send.mockResolvedValue(lost);
    view.click('Rename Laptop');
    view.type('Work\tlaptop');
    view.click('Save');
    await expect.poll(view.alert).toBeTruthy();
    expect(send).toHaveBeenCalledWith('put', '/account/passkeys/7', { name: 'Work laptop' });
    expect(view.field()?.value).toBe('Work laptop');
    refresh.mockResolvedValueOnce({ ...ring, passkeys: [{ ...key, name: 'Work laptop' }] });
    view.click('Save');
    await expect.poll(view.field).toBeNull();
    expect(view.alert()).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
});

test('a confirmed rename leaves later edits ready to save', async () => {
    using view = account();
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.send>>>();
    send.mockReturnValueOnce(reply.promise);
    refresh.mockResolvedValueOnce({ ...ring, passkeys: [{ ...key, name: 'Work' }] });
    view.click('Rename Laptop');
    view.type('Work');
    const save = view.click('Save');
    expect(save.getAttribute('aria-busy')).toBe('true');
    view.type('Work laptop');
    reply.resolve({ ok: true, status: 204, body: null });
    await expect.poll(() => save.isConnected && save.getAttribute('aria-busy') === 'true').toBe(false);
    expect(view.field()?.value).toBe('Work laptop');
    expect(document.activeElement).toBe(view.field());
});

test('a lost cancellation response is settled by the current pairing link', async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1366, 900);
    const link = { id: 5, name: 'Tablet', expires_at: '2026-12-01T10:15:00Z' };
    using view = account({ ...ring, link });
    refresh.mockResolvedValueOnce(ring);
    send.mockResolvedValue(lost);
    view.click('Rename Laptop');
    view.type('Work laptop');
    const cancel = view.click('Cancel link');
    await expect.poll(() => cancel.getAttribute('aria-busy')).not.toBe('true');
    expect(view.alert()).toBeNull();
    expect(view.field()?.value).toBe('Work laptop');
    await expect.poll(() => document.activeElement?.id).toBe('add-key');
});

test('an unsuccessful pairing link request keeps the chosen device name for retry', async () => {
    using view = account();
    vi.mocked(getPasskey).mockResolvedValueOnce({});
    send.mockResolvedValueOnce({ ok: true, status: 200, body: {} })
        .mockResolvedValueOnce({ ok: true, status: 204, body: null })
        .mockResolvedValueOnce(lost);
    view.click('Add passkey');
    view.click('Use a passkey');
    await expect.poll(() => document.body.textContent).toContain('On another device');
    view.click('On another device');
    view.type('Study\ttablet');
    view.click('Create link');
    await expect.poll(view.alert).toBeTruthy();
    expect(send).toHaveBeenCalledWith('post', '/account/pairing-links', { name: 'Study tablet' });
    expect(view.field()?.value).toBe('Study tablet');
});

test('a delayed rename error stays out of the add passkey dialog', async () => {
    using view = account();
    const reply = Promise.withResolvers<Awaited<ReturnType<typeof api.send>>>();
    send.mockReturnValueOnce(reply.promise);
    view.click('Rename Laptop');
    view.type('Desk');
    view.click('Save');
    view.click('Add passkey');
    reply.resolve({ ok: false, status: 503, body: null });
    await expect.poll(view.alert).toBeTruthy();
    expect(document.querySelector('dialog[open]')).toBeTruthy();
    expect(document.querySelector('dialog [role=alert]')).toBeNull();
});
