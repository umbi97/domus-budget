// Service worker: offline app shell.
// Static assets: cache-first, so a cold open is instant and independent of
// server reachability.
//
// The cache is versioned as a *set* and is never refreshed one file at a time.
// That matters more than it sounds: the shell is a graph of ES modules, and a
// cache holding a new module next to an old one does not degrade — it fails to
// link, and nothing runs at all. Updating an entry in the background would do
// exactly that, in whatever order the browser happened to request files. So the
// only way a file changes here is a new CACHE name, filled atomically by
// addAll: every page load sees one coherent version.
//
// /api/* is never cached — sync has its own offline handling in the app.
// That rule matches on the path, so it also covers requests to the servers of
// other budgets: any new network call must live under /api/ or it lands in
// the cache as an opaque response.

// Bump on every change under webapp/. The prefix mirrors APP_ID in
// js/config.js and server/main.py; nothing imports across those three, so
// they are kept in step by hand.
const CACHE = 'domus-v6';

const SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/style.css',
  // Starting categories: the client's fallback until the first sync lands.
  '/taxonomy/en.json',
  '/taxonomy/it.json',
  // Classic script: registers this worker and repairs a broken shell.
  '/js/boot.js',
  '/js/app.js',
  '/js/config.js',
  '/js/i18n.js',
  '/js/util.js',
  '/js/formula.js',
  '/js/units.js',
  '/js/db.js',
  '/js/sync.js',
  '/js/pairing.js',
  '/js/quotes.js',
  '/js/data.js',
  '/js/taxonomy.js',
  '/js/buckets.js',
  '/js/flows.js',
  '/js/portfolio.js',
  '/js/recurring.js',
  '/js/renewals.js',
  '/js/draw.js',
  '/js/components.js',
  '/js/charts.js',
  '/js/views/add.js',
  '/js/views/movements.js',
  '/js/views/stats.js',
  '/js/views/investments.js',
  '/js/views/investment-form.js',
  '/js/views/settings.js',
  '/js/views/recurrences.js',
  '/js/views/budgets.js',
  '/js/views/help.js',
  '/js/views/refused.js',
  '/i18n/en.js',
  '/i18n/it.js',
  // Imported dynamically when Help opens: precached anyway, or the one
  // screen whose whole job is to work without a network would not.
  '/i18n/help.en.js',
  '/i18n/help.it.js',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  // Full-bleed variants: Android masks the icon itself, and iOS drops alpha.
  '/icons/icon-maskable-512.png',
  '/icons/icon-180.png',
];

// 'reload' goes past the browser's own HTTP cache. Without it that cache may
// answer with the copies it kept from the previous version, and the new name
// ends up holding the old files.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(
        SHELL.map((path) => new Request(path, { cache: 'reload' })),
      ))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

// Serve from the versioned cache; go to the network only for something the
// cache does not have (an asset not listed in SHELL), and keep that copy.
// A hit is never revalidated: see the note at the top of this file.
async function cacheFirst(request, fallbackPath) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request)
    || (fallbackPath && await cache.match(fallbackPath));
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return; // network only
  }
  // Navigations (opening the PWA at start_url `/`): routing is hash-based, so the
  // navigation path is always `/` — fall back to the precached index.html.
  const fallback = event.request.mode === 'navigate' ? '/index.html' : null;
  event.respondWith(cacheFirst(event.request, fallback));
});
