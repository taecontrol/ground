import '../../resources/css/app.css';
import { http } from '@inertiajs/react';
import { beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { begin, edit, release, resume } from '@/components/notes/saving';
import { UnsavedText } from '@/components/UnsavedText';
import { forgetUnsaved, hasUnsaved, keepUnsavedOf } from '@/lib/unsaved';
import { renderPage } from './render';

const ANA = 1;
const text = { title: 'Paper order', body: 'Two boxes of A4', tags: [] };
const note = { opening: 'left', space: 'billing', number: 7, seen: 1, sending: null, text };
const reply = { person: ANA, number: 9, start: 1, text: 'Agreed for Monday' };
const request = vi.spyOn(http.getClient(), 'request');

const records = () => Object.keys(localStorage).filter((key) => key.startsWith('ground.unsaved.'));
const stored = () => records().map((key) => localStorage.getItem(key));
const leave = (key: string, person: number, kept: object) =>
    localStorage.setItem(`ground.unsaved.${key}`, JSON.stringify({ person, notes: [], replies: [], ...kept }));

function answer(status: number, body: object = {}) {
    const response = { status, data: JSON.stringify(body), headers: {} };
    return status < 400 ? Promise.resolve(response) : Promise.reject(Object.assign(new Error(), { response }));
}

const savedNote = { ...text, number: 7, text_version: 2, new_version: true, also_changed_by: [], citations: [] };

function write(body: string) {
    const start = resume(null);
    begin(start, 'billing', null);
    edit(start.opening, { title: 'Paper order', body });
    onTestFinished(() => release(start.opening));
    return start.opening;
}

beforeAll(async () => {
    const held = Promise.withResolvers<void>();
    await new Promise<void>((resolve) => {
        void navigator.locks.request('ground.unsaved.open', () => {
            resolve();
            return held.promise;
        });
    });
    leave('open', ANA, { notes: [{ ...note, text: { ...text, title: 'Open in another tab' } }] });
    leave('closed', ANA, { notes: [note, { opening: 'broken' }], replies: [reply, null] });
    leave('other', 2, { notes: [{ ...note, text: { ...text, title: 'Written by someone else' } }] });
    localStorage.setItem('ground.unsaved.unreadable', '{');
    await keepUnsavedOf(ANA);
    held.resolve();
});

beforeEach(() => {
    request.mockReset();
});

test('text left by a closed page is offered, and leaves the device once saved', async () => {
    expect(stored().join()).toContain('Open in another tab');
    expect(stored().join()).not.toContain('Written by someone else');
    expect(records()).toHaveLength(2);
    localStorage.removeItem('ground.unsaved.open');

    const { container } = renderPage(<UnsavedText />, '/', { spaces: [{ id: 'billing', name: 'Billing' }] });
    const button = (name: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent?.trim() === name)!;
    button('See it').click();
    await expect.poll(() => container.querySelectorAll('dialog li').length).toBe(2);
    expect([...container.querySelectorAll('dialog h3')].map((title) => title.textContent)).toEqual([
        'Paper order',
        'Reply on note 9',
    ]);

    const refusal = Promise.withResolvers<never>();
    request.mockImplementation(() => refusal.promise);
    button('Save and open').click();
    await expect.poll(() => request.mock.calls.length).toBe(1);
    expect(JSON.parse(stored()[0]!).notes).toHaveLength(1);
    answer(404).catch(refusal.reject);
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toMatch(/can’t save this text/);
    expect(stored().join()).toContain('Two boxes of A4');

    request.mockImplementation(() => answer(200, savedNote));
    button('Save and open').click();
    await expect.poll(() => container.querySelectorAll('dialog li').length).toBe(1);
    expect(request.mock.calls[1][0]).toMatchObject({ method: 'put', url: '/notes/7', data: { seen_text: 1, ...text } });
    expect(stored().join()).not.toContain('Two boxes of A4');
    expect(stored().join()).toContain('Agreed for Monday');

    button('Discard').click();
    await expect.poll(() => button('Discard draft')).toBeTruthy();
    button('Discard draft').click();
    await expect.poll(() => container.querySelector('[role=status]')).toBeNull();
    expect(records()).toEqual([]);
});

test('the device holds what is being written until Ground answers', async () => {
    request.mockImplementation(() => answer(503));
    write('Two boxes of A4');
    await expect.poll(() => stored().join()).toContain('Two boxes of A4');

    request.mockImplementation(() => answer(201, savedNote));
    await expect.poll(records, { timeout: 5000 }).toEqual([]);
});

test('signing out deletes the text of this page and of the closed ones', async () => {
    request.mockImplementation(() => answer(503));
    write('A secret plan');
    leave('another', ANA, { notes: [note] });
    expect(hasUnsaved()).toBe(true);

    forgetUnsaved();

    expect(records()).toEqual([]);
    expect(hasUnsaved()).toBe(false);
    window.dispatchEvent(new Event('pagehide'));
    expect(records()).toEqual([]);
});
