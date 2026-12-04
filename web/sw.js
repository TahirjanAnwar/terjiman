// Terjiman Web's service worker: keeps a copy of the page on the device, so it opens fast and can be installed.
// Translating still needs the internet: requests to Claude and Google never come here.
// A new version is only installed when VERSION below changes; the update button then switches to it.
// The key and the settings are not stored here and are kept.
const VERSION = '1.0.0';
const CACHE = 'terjiman-' + VERSION;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/engine.js',
  'js/i18n.js',
  'js/update.js',
  'js/version.js',
  'locales/en.json',
  'locales/ug.json',
  'locales/tr.json',
  'locales/ar.json',
  'locales/nl.json',
  'fonts/UKIJTuzQ.ttf',
  'fonts/UKIJTuzQB.ttf',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async file => {
      // 'reload' skips the browser's own cache, so a new version gets fresh files.
      const response = await fetch(new Request(file, { cache: 'reload' }));
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      await cache.put(file, response);
    }));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('terjiman-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;                 // Claude and Google: always over the internet
  if (url.pathname.endsWith('/version.json')) return;         // always asked from the internet
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(request, { ignoreSearch: true })) || (await cache.match('./'))
        || (await cache.match('index.html')) || fetch(request);
    })());
    return;
  }
  event.respondWith((async () => {
    const hit = await caches.match(request, { cacheName: CACHE, ignoreSearch: true });
    return hit || fetch(request);
  })());
});
