import '../../resources/css/app.css';
import { flushSync } from 'react-dom';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { AddMembers } from '@/components/spaces/AddMembers';
import { render } from './render';

const agent = { id: 2, name: 'Faro', kind: 'agent', paused: false, blocked: false } as const;

test('choosing Write in a narrow panel at double font size cannot grant access', () => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = '32px';
    onTestFinished(() => {
        root.style.fontSize = previous;
    });
    const change = vi.fn(async () => true);
    const { container } = render(
        <AddMembers space={{ people: [], agents: [], candidates: [agent] }} onChange={change} />,
    );
    container.style.width = '244px';
    const write = container.querySelector<HTMLInputElement>('input[value=write]')!;
    const { x, y, width, height } = write.labels![0].getBoundingClientRect();
    const target = document.elementFromPoint(x + width / 2, y + height / 2) as HTMLElement;
    flushSync(() => target.click());
    expect(change).not.toHaveBeenCalled();
    expect(write.checked).toBe(true);
});

test('a lost reply keeps Undo when the refreshed Space confirms the grant', async () => {
    const reply = Promise.withResolvers<boolean>();
    const change = vi.fn(() => reply.promise);
    const { container, show } = render(
        <AddMembers space={{ people: [], agents: [], candidates: [agent] }} onChange={change} />,
    );
    const read = container.querySelector<HTMLInputElement>('input[value=read]')!;
    const write = container.querySelector<HTMLInputElement>('input[value=write]')!;
    const button = container.querySelector('button')!;
    expect(read.checked).toBe(true);
    flushSync(() => write.click());
    flushSync(() => button.click());
    expect(change).toHaveBeenCalledWith(agent, 'write');
    expect(read.matches(':disabled')).toBe(true);
    expect(container.textContent).not.toContain('Added');

    show(
        <AddMembers
            space={{ people: [], agents: [{ ...agent, owner: 'Ana', access: 'write' }], candidates: [] }}
            onChange={change}
        />,
    );
    reply.resolve(false);
    await expect.poll(() => container.querySelector('button')?.getAttribute('aria-busy')).not.toBe('true');
    expect(container.textContent).toContain('Added · Write');
    expect(container.querySelector('button')?.textContent).toBe('Undo');
});
