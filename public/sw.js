const CACHE = `ground-offline-${self.location.search.slice(1)}`;
const SCREEN = '/offline';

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

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') {
        return;
    }
    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(async () => (await kept(SCREEN)) ?? Response.error()));
        return;
    }
    const { origin, pathname } = new URL(request.url);
    if (origin === self.location.origin && pathname.startsWith('/build/')) {
        event.respondWith(kept(request).then((asset) => asset ?? fetch(request)));
    }
});
