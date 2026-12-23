import '../../resources/css/app.css';
import { http } from '@inertiajs/react';
import { beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { begin, edit, release, resume, touchBody } from '@/components/notes/saving';
import { useReply } from '@/components/inbox/useReply';
import { UnsavedText } from '@/components/UnsavedText';
import { forgetUnsaved, hasUnsaved, keepUnsavedOf } from '@/lib/unsaved';
import type { InboxRow } from '@/types';
import { render, renderPage } from './render';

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
        '#7 Paper order',
        'Reply on note #9',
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
    expect(request.mock.calls[1][0]).toMatchObject({
        method: 'put',
        url: '/notes/7',
        data: { person: ANA, seen_text: 1, ...text },
    });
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

function show() {
    const { container } = renderPage(<UnsavedText />, '/', { spaces: [{ id: 'billing', name: 'Billing' }] });
    const buttons = (name: string) =>
        [...container.querySelectorAll('button')].filter((each) => each.textContent?.trim() === name);
    return { container, press: (name: string, place = 0) => buttons(name)[place].click(), buttons };
}

async function returnAs(person: number) {
    await keepUnsavedOf(person);
    onTestFinished(async () => {
        forgetUnsaved();
        await keepUnsavedOf(ANA);
    });
}

test('a body typed without a pause is on the device before the first save', async () => {
    const opening = write('');
    let body = '';
    for (let word = 0; word < 16; word++) {
        body += ` word${word}`;
        touchBody(opening, () => body);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(request).not.toHaveBeenCalled();
    expect(stored().join()).toContain('word3');
    request.mockImplementation(() => answer(201, savedNote));
    await expect.poll(records, { timeout: 5000 }).toEqual([]);
});

test('discarding a text stops the save that was being retried', async () => {
    await returnAs(2);
    leave('retried', ANA, { notes: [note] });
    await keepUnsavedOf(ANA);
    const { press, buttons, container } = show();
    request.mockImplementation(() => answer(503));
    press('See it');
    await expect.poll(() => buttons('Save and open').length).toBe(1);
    press('Save and open');
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toMatch(/Retrying/);
    press('Discard');
    await expect.poll(() => buttons('Discard draft').length).toBe(1);
    press('Discard draft');
    await expect.poll(records).toEqual([]);

    request.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(request).not.toHaveBeenCalled();
});

test('another person who signs in finds nothing of the previous one on the device', async () => {
    request.mockImplementation(() => answer(503));
    write('A secret plan');
    expect(stored().join()).toContain('A secret plan');
    await returnAs(2);
    expect(records()).toEqual([]);
    expect(hasUnsaved()).toBe(false);
});

test('a full device keeps one copy of the text it hands over', async () => {
    await returnAs(2);
    leave('full', ANA, { notes: [note] });
    onTestFinished(() => localStorage.removeItem('filler'));
    let filler = 'x'.repeat(4_000_000);
    for (let step = 1_000_000; step >= 1; step = Math.floor(step / 2)) {
        try {
            localStorage.setItem('filler', filler + 'x'.repeat(step));
            filler += 'x'.repeat(step);
            step *= 2;
        } catch {}
    }
    expect(() => localStorage.setItem('more', 'x')).toThrow();
    await keepUnsavedOf(ANA);
    expect(records()).toHaveLength(1);
    expect(stored().join()).toContain('Two boxes of A4');
    forgetUnsaved();
    expect(records()).toEqual([]);
});

const row = {
    number: 9,
    start_revision: 1,
    revision: 1,
    message: 'Offer Acme 300 units?',
    proposal: '300 units at 66',
    sender: { id: 3 },
} as InboxRow;

async function returnToTwoReplies() {
    await returnAs(2);
    const seen = { revision: 1, text_version: 1, card_version: 1 };
    const shown = { number: 9, can_write: true, text_version: 1, card: { version: 1 } } as never;
    leave('one', ANA, { replies: [{ ...reply, text: 'Confirmed', seen }] });
    leave('two', ANA, { replies: [{ ...reply, text: 'Wait for finance', seen }] });
    await keepUnsavedOf(ANA);

    let editor: ReturnType<typeof useReply>['editor'];
    function Request() {
        editor = useReply(ANA, row, shown, () => {}, [row]).editor;
        return null;
    }
    render(<Request />);
    const live = editor!.draft;
    const { press, buttons, container } = show();
    press('See it');
    await expect.poll(() => buttons('Open request').length).toBe(2);
    return {
        live,
        other: live === 'Confirmed' ? 'Wait for finance' : 'Confirmed',
        editor: () => editor!,
        openInstead: (text: string) => {
            const texts = [...container.querySelectorAll('dialog li p')].map((shown) => shown.textContent);
            press('Open request', texts.indexOf(text));
        },
    };
}

const storedReplies = () =>
    stored().flatMap((record) => (JSON.parse(record!).replies as { text: string }[]).map(({ text }) => text));

test('two replies to one request stay apart, and the device keeps only what the person wrote', async () => {
    const { live, other, editor, openInstead } = await returnToTwoReplies();
    openInstead(other);
    await expect.poll(() => editor().draft).toBe(other);
    editor().edit(`${other} team`);
    await expect.poll(() => editor().draft).toBe(`${other} team`);
    expect(storedReplies().sort()).toEqual([live, `${other} team`].sort());

    editor().edit('');
    await expect.poll(() => editor().draft).toBe('');
    expect(storedReplies()).toEqual([live]);
    editor().edit('Agreed');
    expect(stored().join()).toContain('Agreed');
    expect(stored().join()).not.toContain('300 units');
});

test.for([204, 403])('the answer %i to a reply leaves the other one, now open, in place', async (status) => {
    const { live, other, editor, openInstead } = await returnToTwoReplies();
    const answered = Promise.withResolvers<void>();
    request.mockImplementation(({ url }) =>
        answered.promise.then(() => answer(url === '/inbox/9/reply' ? status : 204)),
    );
    void editor().send();
    openInstead(other);
    await expect.poll(() => editor().draft).toBe(other);
    expect(storedReplies()).toContain(live);

    answered.resolve();
    await expect.poll(() => editor().busy).toBeFalsy();
    await expect.poll(storedReplies).toEqual(status === 204 ? [other] : [other, live]);
    expect(editor().draft).toBe(other);
});

test('the text a page of someone else still holds leaves the device', async () => {
    await returnAs(2);
    const held = Promise.withResolvers<void>();
    onTestFinished(() => held.resolve());
    await new Promise<void>((resolve) => {
        void navigator.locks.request('ground.unsaved.theirs', () => {
            resolve();
            return held.promise;
        });
    });
    leave('theirs', 2, { notes: [note] });
    await keepUnsavedOf(ANA);
    expect(records()).toEqual([]);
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
