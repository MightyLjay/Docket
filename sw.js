/* Docket's service worker. It stores the app's files on install so the board
   opens with no connection, and serves them from that store first.

   Change VERSION whenever any file in FILES changes. Browsers then download
   the new set in the background, and the page offers a reload once it is
   ready. Old caches are removed when the new version takes over. */

const VERSION = 'v11';
const CACHE = `docket-${VERSION}`;
const FILES = [
  './',
  './index.html',
  './app.css',
  './manifest.webmanifest',
  './js/main.js',
  './js/store.js',
  './js/db.js',
  './js/sync.js',
  './js/view.js',
  './js/drag.js',
  './js/flap.js',
  './js/hood.js',
  './js/offline.js',
  './js/history.js',
  './js/travel.js',
  './js/insights-view.js',
  './js/panel.js',
  './js/dialog.js',
  './js/devices.js',
  './js/qr.js',
  './js/share.js',
  './js/ai.js',
  './js/assistant.js',
  './fonts/barlow-condensed-600-latin.woff2',
  './fonts/barlow-condensed-600-latin-ext.woff2',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, so a new version never stores stale files.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Only Docket's own caches: other apps on the same site keep theirs.
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('docket-') && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const stored = await cache.match(request, { ignoreSearch: true });
    if (stored) return stored;
    try {
      return await fetch(request);
    } catch (error) {
      // Offline and not stored: a page load still gets the board.
      const board = request.mode === 'navigate' ? await cache.match('./') : undefined;
      if (board) return board;
      throw error;
    }
  })());
});
