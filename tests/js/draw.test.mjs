// Drawing a screen: one page at a time, and never over what is being typed.
//
// Just enough of a document to run js/draw.js in, and nothing that decides
// anything: the order in which overlapping drawings finish is what is under
// test, and that is set by each test.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = {
  activeElement: null,
  createDocumentFragment: () => {
    const items = [];
    return { items, append: (...nodes) => items.push(...nodes) };
  },
};
const { draw, watchTyping } = await import('../../app/src/old/draw.js');

function screen() {
  const node = { shown: ['before'], swaps: 0 };
  node.replaceChildren = (page) => {
    node.shown = page ? page.items : [];
    node.swaps += 1;
  };
  return node;
}

// A render that waits until it is told to finish, like one reading the database.
function slow(text) {
  let finish;
  const ready = new Promise((resolve) => { finish = resolve; });
  return { finish, render: async (page) => { await ready; page.append(text); } };
}

test('two drawings at once leave one page, the later one', async () => {
  for (const order of [['a', 'b'], ['b', 'a']]) {
    const view = screen();
    const a = slow('a');
    const b = slow('b');
    const both = [draw(view, a.render), draw(view, b.render)];
    for (const name of order) (name === 'a' ? a : b).finish();
    await Promise.all(both);
    assert.deepEqual(view.shown, ['b'], `finished in the order ${order}`);
    assert.equal(view.swaps, 1);
  }
});

test('the old page stays until the new one is whole', async () => {
  const view = screen();
  const next = slow('next');
  const drawing = draw(view, next.render);
  assert.deepEqual(view.shown, ['before']);
  next.finish();
  await drawing;
  assert.deepEqual(view.shown, ['next']);
});

test('redraw draws the same screen in the same place', async () => {
  const view = screen();
  let count = 0;
  let again;
  await draw(view, async (page, redraw) => {
    count += 1;
    again = redraw;
    page.append(`drawing ${count}`);
  });
  await again();
  assert.deepEqual(view.shown, ['drawing 2']);
});

test('a screen that fails to draw does not leave the previous one', async () => {
  const view = screen();
  await assert.rejects(draw(view, async () => { throw new Error('no'); }));
  assert.deepEqual(view.shown, []);

  // Unless something newer has been drawn since.
  let fail;
  const failing = draw(view, () => new Promise((_, no) => { fail = no; }));
  await draw(view, async (page) => page.append('newer'));
  fail(new Error('no'));
  await assert.rejects(failing);
  assert.deepEqual(view.shown, ['newer']);
});

// --- typing ----------------------------------------------------------------

const input = (value = '') => ({
  value, defaultValue: value, matches: (css) => css.includes('input'),
});

function form(...fields) {
  const inside = new Set(fields);
  let listener;
  return {
    addEventListener: (_, fn) => { listener = fn; },
    contains: (node) => inside.has(node),
    type(field, text) {
      field.value = text;
      document.activeElement = field;
      listener({ target: field });
    },
    leave: () => { document.activeElement = null; },
    remove: (field) => inside.delete(field),
  };
}

test('a field somebody is in, or has typed in, holds the redraw back', () => {
  const name = input('Anna');
  const other = input();
  const view = form(name, other);
  const typing = watchTyping(view);
  assert.equal(typing(), false);

  document.activeElement = other;   // in it, nothing typed yet
  assert.equal(typing(), true);
  view.leave();
  assert.equal(typing(), false);

  view.type(name, 'Anna Maria');    // typed, and moved on without saving
  view.leave();
  assert.equal(typing(), true);
  view.type(name, 'Anna');          // back to what it was
  view.leave();
  assert.equal(typing(), false);

  view.type(name, 'Annalisa');      // saved: the page is drawn again
  view.leave();
  view.remove(name);
  assert.equal(typing(), false);
});

test('a field somewhere else does not', () => {
  const view = form(input());
  const typing = watchTyping(view);
  document.activeElement = input();   // in a sheet, which is not redrawn
  assert.equal(typing(), false);
  document.activeElement = null;
});
