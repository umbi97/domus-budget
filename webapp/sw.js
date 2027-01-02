// Service worker: offline app shell.
// Static assets: cache-first, so a cold open is instant and independent of
// server reachability.
//
// The cache is versioned as a *set* and is never refreshed one file at a time.
// That matters more than it sounds: the shell is a page that names its scripts,
// and a cache holding a new page next to an old script does not degrade — it
// fails to load, and nothing runs at all. Updating an entry in the background
// would do exactly that, in whatever order the browser happened to request
// files. So the only way a file changes here is a new CACHE name, filled
// atomically by addAll: every page load sees one coherent version.
//
// The set before the current one is kept until the next. A page waits to load
// the new version while somebody is typing in it, and may still ask for a file
// of its own that it had not needed until then. Only what is under /assets/ is
// taken from there: those names change with their content, so a file cannot be
// the wrong one.
//
// /api/* is never cached — sync has its own offline handling in the app.
// That rule matches on the path, so it also covers requests to the servers of
// other budgets: any new network call must live under /api/ or it lands in
// the cache as an opaque response.

// The build fills in both lines below (service-worker.ts). The name is derived
// from the files themselves, so any change to the app moves it. Its prefix
// mirrors APP_ID in app/src/core/config.js and server/main.py; nothing imports
// across those three, so they are kept in step by hand.
const CACHE = 'domus-62a0e379c433';

const SHELL = [
  '/',
  '/assets/archivo-latin-ext-wdth-normal-7khWdh9v.woff2',
  '/assets/archivo-latin-wdth-normal-DY7AcnAa.woff2',
  '/assets/help.en-J-PpGfmn.js',
  '/assets/help.it-tVk7VqKa.js',
  '/assets/index-CRjnbcRp.js',
  '/assets/index-DFRE7S6E.css',
  '/assets/martian-mono-latin-400-normal-DZsjfPjH.woff2',
  '/assets/martian-mono-latin-600-normal-BlUmYrg6.woff2',
  '/boot.js',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/icon.svg',
  '/index.html',
  '/licences.txt',
  '/manifest.json',
  '/taxonomy/en.json',
  '/taxonomy/it.json',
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
        // In the order they were made: the last of the others is the one before.
        keys.filter((k) => k !== CACHE).slice(0, -1).map((k) => caches.delete(k)),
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
  if (new URL(request.url).pathname.startsWith('/assets/')) {
    const before = await caches.match(request);
    if (before) return before;
  }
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
