import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vite-plus/test';
import { NoteCard } from '@/components/notes/NoteCard';
import { LocaleProvider } from '@/i18n/locale';
import type { Assignee } from '@/types';

test('a focused state button keeps showing new card values between edits', () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const mara = { id: 1, name: 'Mara Gil' };
    const ana = { id: 2, name: 'Ana Sol' };
    function show(version: number, assignee: Assignee, due: string | null) {
        const note = {
            number: 12,
            can_write: true,
            card: { version, value: { state: 2, assignee, due, external_reference: null } },
            states: [{ id: 2, en: 'Doing', es: 'En curso', finished: false }],
            assignees: [mara, ana],
            assignee_has_access: true,
        };
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <NoteCard space="operations" note={note} history={() => {}} />
                </LocaleProvider>,
            ),
        );
    }
    try {
        show(1, mara, null);
        const state = container.querySelector<HTMLButtonElement>('button[aria-label="State, Doing"]')!;
        flushSync(() => state.focus());
        show(2, ana, '2027-04-01');
        expect(document.activeElement).toBe(state);
        expect(container.innerText).toContain(ana.name);
        expect(container.innerText).toContain('1 Apr 2027');
        const field = container.querySelector<HTMLInputElement>('#card-reference')!;
        flushSync(() => {
            field.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'order-28');
            field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        show(3, mara, null);
        expect(container.innerText).toContain(mara.name);
        expect(field.value).toBe('order-28');
    } finally {
        root.unmount();
        container.remove();
    }
});

test('moving Done to the first column does not finish new cards', () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const note = {
        number: 12,
        can_write: true,
        card: { version: 0, value: null },
        states: [
            { id: 3, en: 'Done', es: 'Terminada', finished: true },
            { id: 2, en: 'Doing', es: 'En curso', finished: false },
            { id: 1, en: 'To do', es: 'Por hacer', finished: false },
        ],
        assignees: [],
        assignee_has_access: true,
    };
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <NoteCard space="operations" note={note} history={() => {}} />
                </LocaleProvider>,
            ),
        );
        flushSync(() => container.querySelector<HTMLButtonElement>('#create-card')!.click());
        expect(container.querySelector('[aria-controls="card-state"]')?.textContent).toBe('To do');
    } finally {
        root.unmount();
        container.remove();
    }
});

test('replacing the add action with the state name field keeps the picker open', () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const note = {
        number: 12,
        can_write: true,
        card: { version: 0, value: null },
        states: [{ id: 1, en: 'To do', es: 'Por hacer', finished: false }],
        assignees: [],
        assignee_has_access: true,
    };
    try {
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <NoteCard space="operations" note={note} history={() => {}} />
                </LocaleProvider>,
            ),
        );
        flushSync(() => container.querySelector<HTMLButtonElement>('#create-card')!.click());
        const state = container.querySelector<HTMLButtonElement>('[aria-controls=card-state]')!;
        flushSync(() => state.click());
        const action = Array.from(container.querySelectorAll<HTMLButtonElement>('#card-state [role=menuitem]')).find(
            (item) => item.textContent === 'Add state',
        )!;
        action.focus();
        container.addEventListener('click', () => flushSync(() => {}), { once: true });
        flushSync(() => action.click());
        expect(state.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement?.id).toBe('state-name');
        expect(document.activeElement?.closest('[role=menu]')).toBeNull();
        flushSync(() =>
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
        );
        expect(document.activeElement).toBe(state);
    } finally {
        root.unmount();
        container.remove();
    }
});
