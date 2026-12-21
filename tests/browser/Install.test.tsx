import { router } from '@inertiajs/react';
import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { AccountMenu } from '@/components/AccountMenu';
import { InstallSteps } from '@/components/InstallSteps';
import { stepsFor, watchInstallPrompt } from '@/lib/install';
import { openKeptScreen } from '@/lib/offline';
import template from '../../resources/views/app.html?raw';
import { render } from './render';

const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';

test.each([
    [
        'Safari on an iPhone',
        `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5) ${webkit} Version/18.5 Mobile Safari/604.1`,
        5,
        'phone',
    ],
    [
        'Chrome on an iPhone',
        `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5) ${webkit} CriOS/140.0 Mobile Safari/604.1`,
        5,
        'phone',
    ],
    ['an app that embeds a page', `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5) ${webkit} Mobile/15E148`, 5, null],
    [
        'Safari on an iPad',
        `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/18.5 Safari/605.1.15`,
        5,
        'phone',
    ],
    [
        'Safari on a Mac',
        `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/18.5 Safari/605.1.15`,
        0,
        'mac',
    ],
    [
        'an earlier Safari',
        `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/16.6 Safari/605.1.15`,
        0,
        null,
    ],
    [
        'Chrome on a Mac',
        `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Chrome/140.0 Safari/537.36`,
        0,
        null,
    ],
])('%s gets the steps that work there', (_, agent, touchPoints, steps) => {
    expect(stepsFor(agent, touchPoints)).toBe(steps);
});

test('the account menu offers to install only while the browser can', async () => {
    watchInstallPrompt();
    render(<AccountMenu name="Ana Morales" isAdmin={false} />);
    await page.getByRole('button', { name: 'Ana Morales' }).click();
    const install = page.getByRole('button', { name: 'Install Ground' });
    expect(install.query()).toBeNull();

    const prompt = vi.fn(async () => {});
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));
    await install.click();

    expect(prompt).toHaveBeenCalledOnce();
    await page.getByRole('button', { name: 'Ana Morales' }).click();
    expect(install.query()).toBeNull();
});

test('the phone steps name the controls they draw', async () => {
    render(<InstallSteps on="phone" onClose={() => {}} />);

    const step = page.getByRole('listitem').first();
    await expect.element(step.getByRole('img', { name: 'Page Menu' })).toBeVisible();
    await expect.element(step.getByRole('img', { name: 'Share' })).toBeVisible();
});

test('the kept offline screen takes the address and the language of the visit and forgets the history', () => {
    const forget = vi.spyOn(router, 'clearHistory');
    const embedded = document.createElement('script');
    embedded.type = 'application/json';
    embedded.dataset.page = 'app';
    embedded.textContent = JSON.stringify({ component: 'Offline', url: '/offline', props: { locale: 'en' } });
    document.body.append(embedded);
    document.cookie = 'ground_locale=es; path=/';
    onTestFinished(() => {
        forget.mockRestore();
        embedded.remove();
        document.cookie = 'ground_locale=; path=/; max-age=0';
    });

    expect(openKeptScreen()).toMatchObject({
        url: window.location.pathname + window.location.search,
        props: { locale: 'es' },
    });
    expect(forget).toHaveBeenCalledOnce();

    embedded.textContent = JSON.stringify({ component: 'Home', url: '/', props: { locale: 'en' } });
    expect(openKeptScreen()).toBeUndefined();
    expect(forget).toHaveBeenCalledOnce();
});

test.each([
    ['opens again', 'nothing on screen', '', 2],
    ['stays', 'a screen already open', '<main></main>', 1],
])('Ground %s when its code never arrives with %s', async (_, __, screen, visits) => {
    const frame = document.createElement('iframe');
    const opened = vi.fn();
    frame.addEventListener('load', opened);
    frame.srcdoc = template
        .replace(/\{\{ vite\(.*\}\}/, '<script type="module" src="/build/missing.js"></script>')
        .replace('{{ inertia }}', `<div id="app">${screen}</div>`);
    document.body.append(frame);
    onTestFinished(() => frame.remove());

    await expect.poll(() => opened.mock.calls.length, { timeout: 4000 }).toBeGreaterThanOrEqual(1);
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
    expect(opened).toHaveBeenCalledTimes(visits);
});
