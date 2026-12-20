import { flushSync } from 'react-dom';
import { expect, test, vi } from 'vite-plus/test';
import { AddMembers } from '@/components/spaces/AddMembers';
import { render } from './render';

test('a lost reply keeps Undo when the refreshed Space confirms the grant', async () => {
    const agent = { id: 2, name: 'Faro', kind: 'agent', paused: false, blocked: false } as const;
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
