import '../../resources/css/app.css';
import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import { http, router } from '@inertiajs/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { noteExtensions } from '@/components/notes/editor';
import { literal } from '@/components/notes/literal';
import { SaveShared } from '@/components/spaces/SaveShared';
import { en } from '@/i18n/en';
import { forgetUnsaved } from '@/lib/unsaved';
import { renderPage } from './render';

const request = vi.spyOn(http.getClient(), 'request');
const visit = vi.spyOn(router, 'visit');
const spaces = [
    { id: 'billing', name: 'Billing', purpose: '' },
    { id: 'marketing', name: 'Marketing', purpose: '' },
];

beforeEach(() => {
    request.mockReset();
    visit.mockReset().mockImplementation(() => {});
});

async function arrive(fields: Record<string, string | File>) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const cache = await caches.open('ground-shared');
    await cache.put('/share', new Response(form));
}

function screen() {
    const { container, show } = renderPage(<SaveShared />, '/share', { spaces });
    const press = (name: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent?.includes(name))!.click();
    return { container, press, leave: () => show(null) };
}

function answer(status: number, body: object = {}) {
    const response = { status, data: JSON.stringify(body), headers: {} };
    return status < 400 ? Promise.resolve(response) : Promise.reject(Object.assign(new Error(), { response }));
}

const saved = {
    number: 7,
    title: '',
    body: '',
    tags: [],
    text_version: 1,
    new_version: true,
    also_changed_by: [],
    citations: [],
};

test('a shared link becomes a note in the Space the person chooses, after another Space refuses it', async () => {
    await arrive({ title: 'Print prices', text: '', url: 'https://example.org/a_b?c=1&d=2' });
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain('https://example.org/a_b?c=1&d=2');
    expect(request).not.toHaveBeenCalled();

    request.mockImplementation(() => answer(403));
    press('Billing');
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(en.shareRefused);
    expect(container.textContent).toContain('Print prices');

    request.mockImplementation(() => answer(201, saved));
    press('Marketing');
    await expect.poll(() => visit.mock.calls[0]?.[0]).toBe('/notes/7');
    expect(request.mock.calls[1][0].url).toBe('/spaces/marketing/notes');
    expect(request.mock.calls[1][0].data).toMatchObject({
        title: 'Print prices',
        body: 'https://example.org/a_b?c=1&d=2',
    });
});

test('a file shared alone names the note', async () => {
    await arrive({ files: new File(['A4'], 'proof.pdf', { type: 'application/pdf' }) });
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain('proof.pdf');
    request.mockImplementation(() => answer(201, saved));
    press('Billing');
    await expect.poll(() => request.mock.calls[0]?.[0].data).toMatchObject({ title: 'proof.pdf', body: '' });
    await expect.poll(() => visit.mock.calls.length).toBe(1);
});

test('the blank lines between two shared paragraphs all stay', () => {
    const editor = new Editor({
        extensions: [...noteExtensions(true, en), Markdown],
        contentType: 'markdown',
        content: literal('one\n\n\n\ntwo\n\nthree'),
    });
    onTestFinished(() => editor.destroy());
    expect(editor.getText({ blockSeparator: '|' })).toBe('one|||two|three');
});

test('text longer than a title stays whole when the app sends it twice', async () => {
    const long = 'word '.repeat(60).trim();
    await arrive({ title: long, text: long });
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain('word');
    request.mockImplementation(() => answer(201, saved));
    press('Billing');
    await expect.poll(() => request.mock.calls[0]?.[0].data).toMatchObject({ body: long });
    await expect.poll(() => visit.mock.calls.length).toBe(1);
});

test('cancelling stops the save that was being retried', async () => {
    await arrive({ text: '  Agreed\n\n\nfor Monday' });
    const { container, press, leave } = screen();
    await expect.poll(() => container.textContent).toContain('Agreed');
    request.mockImplementation(() => answer(503));
    press('Billing');
    await expect.poll(() => container.querySelector('[role=alert]')?.textContent).toBe(en.saveRetrying);
    expect(request.mock.calls[0][0].data).toMatchObject({ body: '&#32; Agreed\n\n\n\nfor Monday' });
    leave();
    request.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(request).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
    expect(await caches.has('ground-shared')).toBe(false);
});

test('a note that is saved but does not open keeps its files after a reload and is not saved twice', async () => {
    const file = new File(['A4'], 'proof.pdf', { type: 'application/pdf' });
    await arrive({ text: 'Proofs', files: file });
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain('proof.pdf');
    request.mockImplementation(() => answer(201, { ...saved, number: 8 }));
    visit.mockImplementation((_, options) => options?.onFinish?.({} as never));
    press('Billing');
    await expect.poll(() => container.textContent).toContain(en.shareSaved);
    expect(container.textContent).toContain('proof.pdf');

    const again = screen();
    await expect.poll(() => again.container.textContent).toContain(en.shareSaved);
    visit.mockImplementation((_, options) => options?.onSuccess?.({} as never));
    again.press(en.openNote);
    expect(visit.mock.calls.at(-1)?.[0]).toBe('/notes/8');
    const sent = (url: string) => request.mock.calls.filter(([call]) => call.url === url);
    expect(sent('/spaces/billing/notes')).toHaveLength(1);
    const uploads = sent('/notes/8/attachments');
    expect(uploads).toHaveLength(1);
    expect((uploads[0][0].data as FormData).get('file')).toMatchObject({ name: 'proof.pdf', size: 2 });
});

test('what was shared leaves the device when the person signs out', async () => {
    await arrive({ text: 'Agreed for Monday' });
    forgetUnsaved();
    await expect.poll(() => caches.has('ground-shared')).toBe(false);
});

test.for([
    '# Not a heading',
    '* 2 * 3 = 6_000_',
    '- one\n- two',
    '1. first\n2) second',
    '> quoted',
    'Total\n===',
    'price\tA4\t\t\n66\t',
    '    const a = 1;  \n    const b = 2;',
    '---',
    '    four spaces\n\ttab',
    '[x](y) ![z](w) <b>bold</b> &amp; `code` ~~old~~ | a | b |',
    'https://example.org/a_b_c?d=*1*&e=2',
    '#12 and \\* a backslash',
    '- [ ] task',
])('shared text keeps every character: %s', (text) => {
    const editor = new Editor({
        extensions: [...noteExtensions(true, en), Markdown],
        contentType: 'markdown',
        content: literal(text),
    });
    onTestFinished(() => editor.destroy());
    const blocks = editor.getJSON().content!;
    expect(blocks.map(({ type }) => type)).toEqual(['paragraph']);
    expect(editor.getText()).toBe(text);
    expect(editor.view.dom.querySelector('strong, em, code, s')).toBeNull();
});
