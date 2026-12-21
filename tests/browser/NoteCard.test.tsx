import '../../resources/css/app.css';
import { page } from 'vite-plus/test/browser';
import { NoteReader } from '@/components/notes/NoteReader';
import { render } from './render';
import { http } from '@inertiajs/react';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { ReferenceErrors } from '@/components/notes/CardReference';
import { NoteCard } from '@/components/notes/NoteCard';
import { en } from '@/i18n/en';
import { LocaleProvider } from '@/i18n/locale';
import type { Assignee, Card } from '@/types';

vi.mock('@inertiajs/react', async (original) => ({
    ...(await original<typeof import('@inertiajs/react')>()),
    usePage: () => ({ props: { person: { id: 2 } } }),
}));

const mara: Assignee = { id: 1, name: 'Mara Gil', kind: 'person' };
const ana: Assignee = { id: 2, name: 'Ana Sol', kind: 'person' };
const scout: Assignee = { id: 3, name: 'Scout', kind: 'agent' };
const note = {
    number: 12,
    can_write: true,
    states: [
        { id: 3, en: 'Done', es: 'Terminada', category: 'finished' as const },
        { id: 2, en: 'Doing', es: 'En curso', category: 'in_progress' as const },
        { id: 1, en: 'To do', es: 'Por hacer', category: 'pending' as const },
    ],
    assignee_has_access: true,
};

function card(version: number, assignee: Assignee, due: string | null = null): Card {
    return { version, value: { state: 2, assignee, due, external_reference: null } };
}

function mountNote(assignees = [mara, ana], locale: 'en' | 'es' = 'en') {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    onTestFinished(() => {
        root.unmount();
        container.remove();
    });
    function show(card: Card | null, states = note.states) {
        flushSync(() =>
            root.render(
                <LocaleProvider initial={locale}>
                    <ReferenceErrors>
                        {card && (
                            <NoteCard
                                space="operations"
                                note={{ ...note, states, assignees, card }}
                                history={() => {}}
                            />
                        )}
                    </ReferenceErrors>
                </LocaleProvider>,
            ),
        );
    }
    const reference = () => container.querySelector<HTMLInputElement>('#card-reference')!;
    return { container, show, reference };
}

function enterReference(field: HTMLInputElement, text: string) {
    flushSync(() => {
        field.focus();
        field.setRangeText(text, 0, field.value.length, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

function startCard() {
    const { container, show } = mountNote([scout]);
    show({ version: 0, value: null });
    flushSync(() => container.querySelector<HTMLButtonElement>('#create-card')!.click());
    const state = container.querySelector<HTMLButtonElement>('[aria-controls=card-state]')!;
    return { container, state };
}

test('card updates preserve focus on the state button and an unfinished reference', () => {
    const { container, show, reference } = mountNote();
    show(card(1, mara));
    const state = container.querySelector<HTMLButtonElement>('button[aria-label="State, Doing, In progress"]')!;
    flushSync(() => state.focus());
    show(card(2, ana, '2027-04-01'));
    expect(document.activeElement).toBe(state);
    expect(container.innerText).toContain(ana.name);
    expect(container.innerText).toContain('1 Apr 2027');
    enterReference(reference(), 'order-28');
    show(card(3, mara));
    expect(container.innerText).toContain(mara.name);
    expect(reference()?.value).toBe('order-28');
    expect(document.activeElement).toBe(reference());
    flushSync(() => reference().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    show(card(4, scout));
    const assignee = container.querySelector<HTMLButtonElement>('[aria-controls="card-who"]')!;
    expect(assignee.getAttribute('aria-label')).toBe('Assignee, Scout, Agent, No access');
    expect(assignee.textContent).toContain('No access');
    flushSync(() => assignee.click());
    const options = container.querySelector('#card-who')!;
    expect(options.textContent).toContain(mara.name);
    expect(options.textContent).toContain(ana.name);
    expect(options.textContent).not.toContain('No access');
});

test('new cards start in To do even after reordering and keep the selected agent', () => {
    const { container, state } = startCard();
    expect(state.textContent).toBe('To do');
    const assignee = container.querySelector<HTMLButtonElement>('[aria-controls="card-who"]')!;
    flushSync(() => assignee.click());
    flushSync(() => container.querySelector<HTMLButtonElement>('#card-who [role=menuitem]')!.click());
    expect(assignee.getAttribute('aria-label')).toBe('Assignee, Scout, Agent');
});

test('replacing the add action with the state name field keeps the picker open', () => {
    const { container, state } = startCard();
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
    const categories = container.querySelectorAll<HTMLInputElement>('#card-state input[type=radio]');
    expect(Array.from(categories, (radio) => radio.value)).toEqual(['pending', 'in_progress', 'finished']);
    expect(categories[0].checked).toBe(true);
    flushSync(() => categories[1].click());
    expect(categories[1].checked).toBe(true);
    flushSync(() =>
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(state.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(state);
});

test('Spanish categories fit the card menu and accept clicks at double text size on a narrow phone', async () => {
    const { innerWidth, innerHeight } = window;
    const style = document.documentElement.style;
    const original = style.fontSize;
    onTestFinished(() => {
        style.fontSize = original;
        return page.viewport(innerWidth, innerHeight);
    });
    await page.viewport(320, 640);
    style.fontSize = '32px';
    const { container, show } = mountNote([mara], 'es');
    show(card(1, mara));
    flushSync(() => container.querySelector<HTMLButtonElement>('[aria-controls=card-state]')!.click());
    const add = page.getByRole('menuitem', { name: 'Añadir estado' }).element() as HTMLButtonElement;
    flushSync(() => add.click());
    await document.fonts.ready;
    const choices = container.querySelectorAll<HTMLElement>('#card-state fieldset label');
    expect(choices).toHaveLength(3);
    for (const choice of choices) {
        expect(choice.scrollWidth).toBeLessThanOrEqual(choice.clientWidth);
        choice.scrollIntoView({ block: 'center' });
        const box = choice.getBoundingClientRect();
        const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const radio = choice.querySelector('input')!;
        expect(target).toBe(radio);
        flushSync(() => radio.click());
        expect(radio.checked).toBe(true);
        expect(container.querySelector('#state-name')).toBeTruthy();
    }
});

test('a duplicate reference rejected after closing the note is still editable on return', async () => {
    const { container, show, reference } = mountNote();
    const reply = Promise.withResolvers<never>();
    const request = vi.spyOn(http.getClient(), 'request').mockReturnValueOnce(reply.promise);
    onTestFinished(() => request.mockRestore());
    show(card(1, ana));
    enterReference(reference(), 'order-28');
    reference().blur();
    show(null);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    try {
        await act(async () => {
            reply.reject({ response: { status: 409, data: JSON.stringify({ reference_in_use: true }) } });
        });
    } finally {
        vi.unstubAllGlobals();
    }
    show(card(1, ana));
    expect(reference().value).toBe('order-28');
    expect(reference().getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('[role=alert]')?.textContent).toBe(en.referenceTaken);
    expect(reference().matches(':read-write')).toBe(true);
    enterReference(reference(), 'order-29');
    expect(reference().value).toBe('order-29');
    expect(reference().getAttribute('aria-invalid')).toBe('false');
    expect(container.querySelector('[role=alert]')).toBeNull();
});

test('the reply on an open note follows a new card revision even when the text is unchanged', async () => {
    const at = '2027-01-01T14:30:00Z';
    const by = { ...mara, client: 'web' };
    const request = {
        number: 58,
        space: 'Print',
        title: 'Quote',
        revision: 2,
        start_revision: 1,
        assigned: true,
        explicit: true,
        sender: scout,
        message: 'Send?',
        proposal: null,
        conversation_url: null,
        until: null,
        due: null,
    };
    function reader(card: Card) {
        return (
            <ReferenceErrors>
                <NoteReader
                    space="print"
                    writable
                    guide={false}
                    tagChoices={[]}
                    joinPrompt={null}
                    onOpenNote={vi.fn()}
                    onClose={vi.fn()}
                    onHistory={vi.fn()}
                    onProblem={vi.fn()}
                    backLabel="Back"
                    note={{
                        ...note,
                        number: request.number,
                        space: 'print',
                        assignees: [ana, mara],
                        card,
                        title: request.title,
                        body: 'Print 500 copies.',
                        tags: [],
                        text_version: 1,
                        at,
                        by,
                        origin: by,
                        created_at: at,
                        trashed: null,
                        citations: [],
                        cited_by: [],
                        files: [],
                        removed_files: [],
                        inbox: { person: ana.id, today: '2027-01-01', active: true, revision: 2, until: null, request },
                    }}
                />
            </ReferenceErrors>
        );
    }
    const { show, container } = render(reader(card(1, ana)));
    await page.getByRole('button', { name: 'Reply to Scout…' }).click();
    await page.getByLabelText('Your reply').fill('Yes');
    show(reader(card(2, ana, '2027-01-05')));
    await vi.waitFor(() => expect(container.textContent).toContain(en.replyNoteChanged));
    expect(document.activeElement).toBe(container.querySelector('textarea[data-draft]'));
    await page.getByRole('button', { name: 'Discard draft' }).click();
});

test('a card draft keeps its reference and asks for a new state when its column disappears', () => {
    const { container, show, reference } = mountNote();
    const blank = { version: 0, value: null };
    show(blank);
    flushSync(() => container.querySelector<HTMLButtonElement>('#create-card')!.click());
    enterReference(reference(), 'order-28');
    show(
        blank,
        note.states.filter((s) => s.id !== 1),
    );
    expect(container.querySelector('[aria-controls=card-state]')?.textContent).toContain(en.chooseState);
    expect(reference().value).toBe('order-28');
    expect(container.querySelector('button:disabled')?.textContent).toBe(en.turnIntoCard);
});
