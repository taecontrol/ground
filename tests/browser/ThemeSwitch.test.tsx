import { expect, onTestFinished, test } from 'vite-plus/test';
import { page, userEvent } from 'vite-plus/test/browser';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { render } from './render';
import '../../resources/css/app.css';

test('choosing a theme repaints the page and System releases the override', async () => {
    const root = document.documentElement;
    onTestFinished(() => {
        delete root.dataset.theme;
        localStorage.removeItem('ground.theme');
    });
    const initial = getComputedStyle(root).backgroundColor;
    render(<ThemeSwitch />);
    await userEvent.tab();
    expect(page.getByRole('radio', { name: 'System' }).element()).toBe(document.activeElement);
    await userEvent.keyboard('{ArrowRight}');
    const light = getComputedStyle(root).backgroundColor;
    await userEvent.keyboard('{ArrowRight}');
    expect(getComputedStyle(root).backgroundColor).not.toBe(light);
    expect(localStorage.getItem('ground.theme')).toBe('dark');
    await userEvent.keyboard('{ArrowRight}');
    expect(getComputedStyle(root).backgroundColor).toBe(initial);
    expect(getComputedStyle(root).colorScheme).toBe('light dark');
});
