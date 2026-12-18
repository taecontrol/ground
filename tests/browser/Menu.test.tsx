import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vite-plus/test';
import { Menu, MenuEntry } from '@/components/ui/Menu';

test('the arrow keys keep the focused entry visible in a scrolling menu', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    try {
        flushSync(() =>
            root.render(
                <Menu id="citations" label="Cited in" wide>
                    {() =>
                        Array.from({ length: 12 }, (_, index) => (
                            <MenuEntry key={index} onClick={() => {}}>
                                Note {index}
                            </MenuEntry>
                        ))
                    }
                </Menu>,
            ),
        );
        const trigger = container.querySelector('button')!;
        const menu = container.querySelector<HTMLElement>('[role=menu]')!;
        menu.style.cssText = 'height: 80px; width: 100px; overflow: auto';
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        const last = menu.lastElementChild!;
        await expect.poll(() => document.activeElement).toBe(last);
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
    } finally {
        root.unmount();
        container.remove();
    }
});
