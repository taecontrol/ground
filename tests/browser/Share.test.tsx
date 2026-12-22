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
const visit = vi.spyOn(router, 'visit').mockImplementation(() => {});
const spaces = [
    { id: 'billing', name: 'Billing', purpose: '' },
    { id: 'marketing', name: 'Marketing', purpose: '' },
];

beforeEach(() => {
    request.mockReset();
    visit.mockClear();
});

async function arrive(fields: Record<string, string | File>) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const cache = await caches.open('ground-shared');
    await cache.put('/share', new Response(form));
}

function screen() {
    const { container } = renderPage(<SaveShared />, '/share', { spaces });
    const press = (name: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent?.includes(name))!.click();
    return { container, press };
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
