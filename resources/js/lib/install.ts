import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
    prompt: () => Promise<unknown>;
}

export type InstallOffer = 'prompt' | 'phone' | 'mac';

const listeners = new Set<() => void>();
let offered: InstallPrompt | null = null;

function offer(next: InstallPrompt | null) {
    offered = next;
    for (const listener of listeners) {
        listener();
    }
}

export function watchInstallPrompt() {
    window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        offer(event as InstallPrompt);
    });
    window.addEventListener('appinstalled', () => offer(null));
}

export function showInstallPrompt() {
    const prompt = offered;
    offer(null);
    void prompt?.prompt();
}

const APP_WINDOW = '(display-mode: standalone), (display-mode: window-controls-overlay)';

function runsAsApp(): boolean {
    return window.matchMedia(APP_WINDOW).matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function stepsFor(agent: string, touchPoints: number): 'phone' | 'mac' | null {
    const browser = /Safari\//.test(agent);
    if (browser && (/iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1))) {
        return 'phone';
    }
    const safari = /Macintosh.*Version\/(\d+).*Safari\//.exec(agent);

    return safari && Number(safari[1]) >= 17 ? 'mac' : null;
}

function currentOffer(): InstallOffer | null {
    if (runsAsApp()) {
        return null;
    }

    return offered ? 'prompt' : stepsFor(navigator.userAgent, navigator.maxTouchPoints);
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function watchWindow(listener: () => void) {
    const app = window.matchMedia(APP_WINDOW);
    app.addEventListener('change', listener);
    return () => app.removeEventListener('change', listener);
}

export function useRunsAsApp(): boolean {
    return useSyncExternalStore(watchWindow, runsAsApp, () => false);
}

export function useInstallOffer(): InstallOffer | null {
    return useSyncExternalStore(subscribe, currentOffer, () => null);
}
