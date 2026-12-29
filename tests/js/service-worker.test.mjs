// Installing an update has to download it.
//
// The worker fills a new cache under a new name, and that guarantee is worth
// nothing if the files come from the browser's own HTTP cache: the phone then
// says it has the new version and goes on running the old one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../../webapp/sw.js', import.meta.url), 'utf8');

test('every file of a new version is fetched past the HTTP cache', async () => {
  const handlers = {};
  let requested = [];
  runInNewContext(source, {
    self: {
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => {},
    },
    caches: { open: async () => ({ addAll: async (list) => { requested = list; } }) },
    Request: class { constructor(url, init) { Object.assign(this, { url }, init); } },
  });
  let installed;
  handlers.install({ waitUntil: (promise) => { installed = promise; } });
  await installed;
  const paths = requested.map((request) => request.url);
  assert.ok(paths.includes('/index.html') && paths.includes('/boot.js'));
  assert.ok(paths.some((path) => /^\/assets\/.*\.js$/.test(path)), 'the app itself');
  assert.ok(requested.every((request) => request.cache === 'reload'));
});
