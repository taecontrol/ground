const CACHE = `ground-offline-${self.location.search.slice(1)}`;
const SCREEN = '/offline';
const SHARED = 'ground-shared';
const SHARE = '/share';

async function keepOfflineScreen() {
    const screen = await fetch(SCREEN, { credentials: 'omit', cache: 'no-store' });
    if (!screen.ok) {
        throw new Error(`The offline screen answered ${screen.status}.`);
    }
    const cache = await caches.open(CACHE);
    const html = await screen.clone().text();
    const assets = Array.from(html.matchAll(/(?:href|src)="([^"]*\/build\/[^"]+)"/g), ([, url]) => url);
    await cache.addAll([...new Set(assets)]);

    for (const sheet of assets.filter((url) => url.endsWith('.css'))) {
        const { href } = new URL(sheet, self.location);
        const styles = await (await cache.match(sheet)).text();
        const fonts = Array.from(
            styles.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g),
            ([, url]) => new URL(url, href).href,
        );
        await cache.addAll([...new Set(fonts)]);
    }

    await cache.put(SCREEN, screen);
}

async function forgetEarlierScreens() {
    const names = await caches.keys();
    const earlier = names.filter((name) => name.startsWith('ground-offline-') && name !== CACHE);
    await Promise.all(earlier.map((name) => caches.delete(name)));
}

async function keepShared(request) {
    const cache = await caches.open(SHARED);
    await cache.put(SHARE, new Response(await request.formData()));

    return Response.redirect(SHARE, 303);
}

async function openNote(path) {
    const [latest] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!latest) {
        await self.clients.openWindow(path);
        return;
    }
    latest.postMessage({ open: path });
    await latest.focus();
}

function kept(request) {
    return caches.match(request, { cacheName: CACHE, ignoreVary: true });
}

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(keepOfflineScreen());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(forgetEarlierScreens());
});

self.addEventListener('push', (event) => {
    const { title, body, lang, path, waiting } = event.data.json();
    event.waitUntil(
        Promise.all([
            self.registration.showNotification(title, {
                body,
                lang,
                tag: 'inbox',
                icon: '/icons/app-192.png',
                badge: '/icons/notification-96.png',
                data: path,
            }),
            self.navigator.setAppBadge?.(waiting).catch(() => {}),
        ]),
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(openNote(event.notification.data));
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const { origin, pathname } = new URL(request.url);
    if (request.method === 'POST' && request.mode === 'navigate' && pathname === SHARE) {
        event.respondWith(keepShared(request));
        return;
    }
    if (request.method !== 'GET') {
        return;
    }
    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(async () => (await kept(SCREEN)) ?? Response.error()));
        return;
    }
    if (origin === self.location.origin && pathname.startsWith('/build/')) {
        event.respondWith(kept(request).then((asset) => asset ?? fetch(request)));
    }
});
