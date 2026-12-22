import '../../resources/css/app.css';
import { http, router } from '@inertiajs/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { Notifications } from '@/components/account/Notifications';
import { en } from '@/i18n/en';
import { endNotificationsOnceSignedOut } from '@/lib/notifications';
import { renderPage } from './render';

const request = vi.spyOn(http.getClient(), 'request');
const unsubscribe = vi.fn(async () => {
    held = null;
    return true;
});
const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const device = {
    endpoint: 'https://push.example/ana',
    getKey: (name: string) => bytes(name === 'auth' ? 'secret??' : 'key>>'),
    options: { applicationServerKey: bytes('sender') },
    unsubscribe,
};
let held: typeof device | null = null;
let answer: NotificationPermission;
const permission = vi.fn<() => NotificationPermission>();

const registration = {
    getNotifications: async () => [],
    pushManager: {
        getSubscription: async () => held,
        subscribe: vi.fn(async () => (held = device)),
    },
};

beforeEach(() => {
    held = null;
    answer = 'granted';
    permission.mockReset().mockReturnValue('default');
    unsubscribe.mockClear();
    request.mockReset().mockResolvedValue({ status: 204, data: '', headers: {} });
    vi.stubGlobal('Notification', {
        get permission() {
            return permission();
        },
        requestPermission: async () => {
            permission.mockReturnValue(answer);
            return answer;
        },
    });
    vi.spyOn(navigator.serviceWorker, 'getRegistration').mockResolvedValue(registration as never);
    vi.spyOn(navigator.serviceWorker, 'ready', 'get').mockResolvedValue(registration as never);
    vi.spyOn(router, 'reload').mockImplementation((options) => options?.onFinish?.({} as never));
});

function screen(on = false) {
    const { container } = renderPage(<Notifications />, '/account', { notifications: { key: 'c2VuZGVy', on } });
    const press = (name: string) =>
        [...container.querySelectorAll('button')].find((each) => each.textContent === name)!.click();
    return { container, press };
}

test('turning on registers this device under the key it was subscribed with', async () => {
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain(en.notificationsOff);
    expect(request).not.toHaveBeenCalled();
    press(en.turnOn);
    await expect
        .poll(() => request.mock.calls[0]?.[0])
        .toMatchObject({
            method: 'put',
            url: '/account/notifications',
            data: {
                endpoint: 'https://push.example/ana',
                device_key: 'a2V5Pj4',
                device_secret: 'c2VjcmV0Pz8',
                sender_key: 'c2VuZGVy',
            },
        });
});

test('a person who does not allow notifications sends nothing and learns where to allow them', async () => {
    answer = 'denied';
    const { container, press } = screen();
    await expect.poll(() => container.textContent).toContain(en.turnOn);
    press(en.turnOn);
    await expect.poll(() => container.textContent).toContain(en.notificationsBlocked);
    expect(container.querySelector('button')).toBeNull();
    expect(request).not.toHaveBeenCalled();
});

test('a device whose browser forgot the subscription does not claim to be on', async () => {
    permission.mockReturnValue('granted');
    const { container } = screen(true);
    await expect.poll(() => container.textContent).toContain(en.turnOn);
});

test('a push service that never answers leaves the person able to try again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    registration.pushManager.subscribe.mockReturnValueOnce(new Promise(() => {}));
    const { container, press } = screen();
    await vi.waitFor(() => expect(container.textContent).toContain(en.turnOn));
    press(en.turnOn);
    await vi.waitFor(() => expect(registration.pushManager.subscribe).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(container.querySelector('[role=alert]')).not.toBeNull());
    expect(container.querySelector('button')!.disabled).toBe(false);
    expect(request).not.toHaveBeenCalled();
});

test('turning off stops this device only after Ground confirms it', async () => {
    held = device;
    permission.mockReturnValue('granted');
    request.mockRejectedValue(Object.assign(new Error(), { response: { status: 500, data: '' } }));
    const { container, press } = screen(true);
    await expect.poll(() => container.textContent).toContain(en.turnOff);
    press(en.turnOff);
    await expect.poll(() => container.querySelector('[role=alert]')).not.toBeNull();
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(container.textContent).toContain(en.turnOff);
});

test('a screen for people who are signed out ends the notifications of this device, and a failure does not', async () => {
    held = device;
    endNotificationsOnceSignedOut();
    const arrive = (component: string, person: object | null) =>
        document.dispatchEvent(
            new CustomEvent('inertia:navigate', { detail: { page: { component, props: { person } } } }),
        );
    arrive('Account', { id: 1 });
    arrive('Error', null);
    arrive('Offline', null);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(unsubscribe).not.toHaveBeenCalled();
    arrive('SignIn', null);
    await expect.poll(() => unsubscribe.mock.calls.length).toBe(1);
});
