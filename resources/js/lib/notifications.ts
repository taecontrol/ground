import { router, usePage } from '@inertiajs/react';
import { useEffect, useRef } from 'react';
import { useLocale } from '@/i18n/locale';
import type { SharedProps } from '@/types';
import { send } from './api';
import { keepWorker } from './offline';

export const ADDRESS = '/account/notifications';
const LONGEST_WAIT = 30_000;

export interface Device {
    endpoint: string;
    device_key: string;
    device_secret: string;
    sender_key: string;
}

export type Reach = 'unsupported' | 'blocked' | 'ready' | 'subscribed';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
    return 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistration() : undefined;
}

async function subscription(): Promise<PushSubscription | null> {
    return (await (await registration())?.pushManager?.getSubscription()) ?? null;
}

function encoded(bytes: ArrayBuffer | null): string {
    return btoa(String.fromCharCode(...new Uint8Array(bytes ?? new ArrayBuffer())))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
}

function deviceOf(held: PushSubscription): Device {
    return {
        endpoint: held.endpoint,
        device_key: encoded(held.getKey('p256dh')),
        device_secret: encoded(held.getKey('auth')),
        sender_key: encoded(held.options.applicationServerKey),
    };
}

export async function reachOf(): Promise<Reach> {
    if (!supported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';

    return Notification.permission === 'granted' && (await subscription()) ? 'subscribed' : 'ready';
}

export async function subscribe(key: string, version: string | null): Promise<Device | null> {
    if ((await Notification.requestPermission()) !== 'granted') return null;

    return Promise.race([
        subscribeWith(key, version),
        new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('No push service answered')), LONGEST_WAIT),
        ),
    ]);
}

async function subscribeWith(key: string, version: string | null): Promise<Device> {
    await keepWorker(version);
    const { pushManager } = await navigator.serviceWorker.ready;
    await (await pushManager.getSubscription())?.unsubscribe();

    return deviceOf(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
}

export async function unsubscribe() {
    await (await subscription())?.unsubscribe();
}

export function showWaiting(count: number) {
    navigator.setAppBadge?.(count).catch(() => {});
}

async function closeNotifications() {
    const shown = (await (await registration())?.getNotifications()) ?? [];
    shown.forEach((notification) => notification.close());
}

export function endNotifications() {
    showWaiting(0);
    void Promise.allSettled([closeNotifications(), unsubscribe()]);
}

export function endNotificationsOnceSignedOut() {
    router.on('navigate', ({ detail: { page } }) => {
        const outside = page.component !== 'Offline' && page.component !== 'Error';
        if (outside && (page.props as Partial<SharedProps>).person === null) endNotifications();
    });
}

export function useNotifications() {
    const { waiting } = usePage<SharedProps>().props;
    const { locale } = useLocale();
    const told = useRef(locale);

    useEffect(() => {
        if (typeof waiting === 'number') showWaiting(waiting);
    }, [waiting]);

    useEffect(() => {
        const close = () => {
            if (!document.hidden) void closeNotifications().catch(() => {});
        };
        close();
        document.addEventListener('visibilitychange', close);
        return () => document.removeEventListener('visibilitychange', close);
    }, [waiting]);

    useEffect(() => {
        if (told.current === locale) return;
        told.current = locale;
        void send('put', `${ADDRESS}/language`);
    }, [locale]);
}
