/// <reference lib="webworker" />
// App shell: cache-first. API: network-first, fall back to last saved copy (offline reading).

// The "webworker" lib types `self` as a generic worker scope; this file runs as a service worker.
const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = 'instanews-v9';
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/icon.svg', '/manifest.webmanifest',
  '/fonts/ibm-plex-sans-latin-wght-normal.woff2', '/fonts/space-grotesk-latin-wght-normal.woff2'];

const remember = (request: Request, res: Response): void => {
  if (res.ok) {
    const copy = res.clone();
    void caches.open(CACHE).then((c) => c.put(request, copy));
  }
};

sw.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => sw.clients.claim()));
});

sw.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== sw.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    e.respondWith(fetch(e.request).then((res) => {
      remember(e.request, res);
      return res;
    }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
    return;
  }

  // Shell: serve cached, refresh in background.
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((res) => {
      remember(e.request, res);
      return res;
    }).catch(async () => hit ?? (await caches.match('/')) ?? Response.error());
    return hit ?? net;
  }));
});
