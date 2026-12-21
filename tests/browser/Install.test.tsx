import { expect, onTestFinished, test, vi } from 'vite-plus/test';
import { page } from 'vite-plus/test/browser';
import { AccountMenu } from '@/components/AccountMenu';
import { stepsFor, watchInstallPrompt } from '@/lib/install';
import { keptScreen } from '@/lib/offline';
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

test('the kept offline screen takes the address and the language of the visit', () => {
    const embedded = document.createElement('script');
    embedded.type = 'application/json';
    embedded.dataset.page = 'app';
    embedded.textContent = JSON.stringify({ component: 'Offline', url: '/offline', props: { locale: 'en' } });
    document.body.append(embedded);
    document.cookie = 'ground_locale=es; path=/';
    onTestFinished(() => {
        embedded.remove();
        document.cookie = 'ground_locale=; path=/; max-age=0';
    });

    expect(keptScreen()).toMatchObject({
        url: window.location.pathname + window.location.search,
        props: { locale: 'es' },
    });

    embedded.textContent = JSON.stringify({ component: 'Home', url: '/', props: { locale: 'en' } });
    expect(keptScreen()).toBeUndefined();
});
