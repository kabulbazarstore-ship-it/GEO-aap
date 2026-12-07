const CACHE_VERSION = 'geo-v3.0.0';
const APP_SHELL = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './manifest.json',
    './icon-192.png',
    './icon-512.png'
];

/* Install: precache app shell */
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then(cache => cache.addAll(APP_SHELL).catch(err => console.warn('Precache partial:', err)))
            .then(() => self.skipWaiting())
    );
});

/* Activate: cleanup old caches */
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => Promise.all(
            keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))
        )).then(() => self.clients.claim())
    );
});

/* Fetch: cache-first for app shell, network-first with cache fallback for others */
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);

    // Skip Firebase, Google APIs (always live)
    if (url.hostname.includes('googleapis.com') ||
        url.hostname.includes('firebase') ||
        url.hostname.includes('firebaseio') ||
        url.hostname.includes('gstatic.com')) {
        return;
    }

    // Local app shell → cache-first
    if (url.origin === location.origin) {
        event.respondWith(
            caches.match(event.request).then(cached => {
                if (cached) return cached;
                return fetch(event.request).then(res => {
                    if (res && res.ok) {
                        const clone = res.clone();
                        caches.open(CACHE_VERSION).then(c => c.put(event.request, clone));
                    }
                    return res;
                }).catch(() => caches.match('./index.html'));
            })
        );
        return;
    }

    // CDN resources → stale-while-revalidate
    event.respondWith(
        caches.match(event.request).then(cached => {
            const network = fetch(event.request).then(res => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_VERSION).then(c => c.put(event.request, clone));
                }
                return res;
            }).catch(() => cached);
            return cached || network;
        })
    );
});

/* Message handler for manual cache clear */
self.addEventListener('message', event => {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
});