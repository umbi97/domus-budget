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

// A page that is waiting for somebody to finish typing runs the version before,
// and may ask for one of its files for the first time.
function worker(caches) {
  const handlers = {};
  const fetched = [];
  runInNewContext(source, {
    self: { addEventListener: (name, handler) => { handlers[name] = handler; }, clients: { claim: async () => {} } },
    URL,
    Response: { error: () => 'error' },
    fetch: async (request) => { fetched.push(request.url); return { ok: false }; },
    caches: {
      keys: async () => [...caches.keys()],
      delete: async (name) => caches.delete(name),
      open: async (name) => ({ match: async (request) => caches.get(name)?.[request.url ?? request] }),
      match: async (request) => [...caches.values()].map((one) => one[request.url]).find(Boolean),
    },
  });
  const run = async (name, event) => {
    let result;
    handlers[name]({ ...event, waitUntil: (promise) => { result = promise; }, respondWith: (promise) => { result = promise; } });
    return result;
  };
  return { run, fetched };
}
const current = source.match(/const CACHE = '([^']+)'/)[1];
const get = (path) => ({ request: { method: 'GET', mode: 'no-cors', url: `https://home.test${path}` } });

test('the version before is kept, and those before it are not', async () => {
  const caches = new Map([['domus-a', {}], ['domus-b', {}], [current, {}]]);
  await worker(caches).run('activate');
  assert.deepEqual([...caches.keys()], ['domus-b', current]);
  const first = new Map([[current, {}]]);
  await worker(first).run('activate');
  assert.deepEqual([...first.keys()], [current]);
});

test('only files whose name says what is in them come from the version before', async () => {
  const [guide, script] = ['https://home.test/assets/help.en-OLD.js', 'https://home.test/boot.js'];
  const { run, fetched } = worker(new Map([['domus-b', { [guide]: 'the old guide', [script]: 'the old script' }], [current, {}]]));
  assert.equal(await run('fetch', get('/assets/help.en-OLD.js')), 'the old guide');
  await run('fetch', get('/boot.js'));
  assert.deepEqual(fetched, [script]);
});
