// A reload that can wait does, until nobody is in the middle of something.

import './setup.mjs';
import test, { beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const { hold, isFree, isLosing, reload, watchLeaving, whenFree, whenStill } = await import(
  '../../app/src/core/unsaved.js');

const listeners = {};
const page = { addEventListener: (name, handler) => { listeners[name] = handler; } };
const looks = (count) => { for (let i = 0; i < count; i += 1) mock.timers.tick(1000); };
let done;

beforeEach(() => {
  done = 0;
  delete globalThis.document;
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

test('nobody has touched the page yet: the update takes over at once', () => {
  whenFree(() => { done += 1; });
  assert.equal(done, 1);
});

test('from the first touch on it is not done in the middle of things', () => {
  watchLeaving(page);
  listeners.pointerdown();
  whenFree(() => { done += 1; });
  assert.equal(done, 0);
  looks(1);
  assert.equal(done, 0, 'one look can fall between two windows');
  looks(1);
  assert.equal(done, 1);
  looks(5);
  assert.equal(done, 1, 'and once is enough');
});

test('it waits for whatever is open, and for all of it', () => {
  const closeWindow = hold(() => true);
  let typed = true;
  const endDraft = hold(() => typed);
  whenFree(() => { done += 1; });
  looks(60);
  assert.equal(done, 0);
  closeWindow();
  looks(60);
  assert.equal(done, 0);
  typed = false;
  looks(2);
  assert.equal(done, 1);
  endDraft();
});

test('a window that opens between two looks starts the wait again', () => {
  whenFree(() => { done += 1; });
  looks(1);
  const close = hold(() => true);
  looks(1);
  close();
  looks(1);
  assert.equal(done, 0);
  looks(1);
  assert.equal(done, 1);
});

test('a field with something in it is somebody typing', () => {
  const field = (tagName, type, value) => {
    globalThis.document = { activeElement: { tagName, type, value } };
    return isFree();
  };
  assert.equal(field('INPUT', 'search', 'rent'), false);
  assert.equal(field('TEXTAREA', 'textarea', 'rent'), false);
  assert.equal(field('INPUT', 'search', ''), true);
  // A tick has a value too, and nobody is typing it.
  assert.equal(field('INPUT', 'checkbox', 'on'), true);
  assert.equal(field('BUTTON', 'button', 'x'), true);
});

test('closing the tab is questioned only if something would be lost', () => {
  watchLeaving(page);
  const asks = () => {
    let asked = false;
    listeners.beforeunload({ preventDefault: () => { asked = true; } });
    return asked;
  };
  assert.equal(asks(), false);
  let changed = false;
  const close = hold(() => true, () => changed);
  assert.equal(asks(), false, 'a window only read');
  changed = true;
  assert.equal(isLosing(), true);
  assert.equal(asks(), true);
  globalThis.location = { reload: () => { done += 1; } };
  reload();
  assert.equal(done, 1);
  assert.equal(asks(), false, 'a reload somebody asked for says nothing');
  close();
});

// --- the other end: public/boot.js, which finds out about the update

const boot = await readFile(new URL('../../webapp/boot.js', import.meta.url), 'utf8');

function startUp({ controlled, ...app }) {
  const worker = {};
  let reloads = 0;
  runInNewContext(boot, {
    window: app,
    document: { documentElement: { dataset: {} } },
    localStorage: { getItem: () => null },
    location: { reload: () => { reloads += 1; } },
    navigator: {
      language: 'en',
      serviceWorker: {
        controller: controlled ? {} : null,
        addEventListener: (name, handler) => { worker[name] = handler; },
        register: () => ({ catch: () => {} }),
      },
    },
    setTimeout: () => {},
  });
  return { update: () => worker.controllerchange(), reloads: () => reloads };
}

test('the update asks the app when, and only once', () => {
  const waiting = [];
  const app = startUp({ controlled: true, __appBooted: true, __whenFree: (go) => waiting.push(go) });
  app.update();
  app.update();
  assert.equal(app.reloads(), 0);
  assert.equal(waiting.length, 1);
  waiting[0]();
  assert.equal(app.reloads(), 1);
});

test('an app that did not start gets its repair at once', () => {
  const app = startUp({ controlled: true });
  app.update();
  assert.equal(app.reloads(), 1);
});

test('the first install loads nothing again', () => {
  const app = startUp({ controlled: false, __appBooted: true, __whenFree: (go) => go() });
  app.update();
  assert.equal(app.reloads(), 0);
});

test('what moves the page waits until the hands are off it', () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + 60_000 });
  whenStill(() => { done += 1; });
  assert.equal(done, 1, 'nobody is touching it');

  watchLeaving(page);
  listeners.pointerdown();
  whenStill(() => { done += 1; });
  looks(3);
  listeners.pointerdown();
  looks(3);
  assert.equal(done, 1, 'an amount is being typed on the pad');
  looks(1);
  assert.equal(done, 2);
  looks(10);
  assert.equal(done, 2, 'and once is enough');
});
