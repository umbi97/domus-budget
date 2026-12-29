// A category changes its name, and every entry filed under it follows.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { filedUnder, reworked } = await import('../../app/src/core/categories.js');

const food = {
  id: 'k1', name: 'Food', icon: '🛒', sort_order: 3, subcategories: ['Shop', 'Out', 'Bar'],
};
const same = food.subcategories.map((name) => ({ was: name, name }));
const row = (id, category, subcategory) => ({ id, category, subcategory, amount_cents: 100 });
const rows = [row('a', 'Food', 'Shop'), row('b', 'Food', 'Out'), row('c', 'Home', 'Shop')];
const filed = (list) => list.map((one) => `${one.id}:${one.category}/${one.subcategory}`);

test('entries are counted under a category, or under one part of it', () => {
  assert.equal(filedUnder(rows, 'Food'), 2);
  assert.equal(filedUnder(rows, 'Food', 'Out'), 1);
  assert.equal(filedUnder(rows, 'Food', 'Bar'), 0);
});

test('a new name is written on every entry under the old one, and no other', () => {
  const made = reworked(food, { name: 'Meals', icon: '🍽', subcategories: same }, rows, []);
  assert.deepEqual(made.category, { ...food, name: 'Meals', icon: '🍽' });
  assert.deepEqual(filed(made.transactions), ['a:Meals/Shop', 'b:Meals/Out']);
  // The rest of the entry is left as it was.
  assert.equal(made.transactions[0].amount_cents, 100);
});

test('a subcategory renamed touches only what is under it', () => {
  const subcategories = [{ was: 'Shop', name: 'Groceries' }, ...same.slice(1)];
  const made = reworked(food, { name: 'Food', icon: food.icon, subcategories }, rows, []);
  assert.deepEqual(made.category.subcategories, ['Groceries', 'Out', 'Bar']);
  // "Shop" exists under Home as well, and that one is not this one.
  assert.deepEqual(filed(made.transactions), ['a:Food/Groceries']);
});

test('two subcategories can take each other’s name', () => {
  const subcategories = [{ was: 'Shop', name: 'Out' }, { was: 'Out', name: 'Shop' }];
  const made = reworked(food, { name: 'Food', icon: food.icon, subcategories }, rows, []);
  assert.deepEqual(filed(made.transactions), ['a:Food/Out', 'b:Food/Shop']);
});

test('a new icon, order or subcategory rewrites no entry', () => {
  const made = reworked(food, {
    name: 'Food', icon: '🍎', subcategories: [...same].reverse().concat({ was: null, name: 'Gifts' }),
  }, rows, []);
  assert.deepEqual(made.category.subcategories, ['Bar', 'Out', 'Shop', 'Gifts']);
  assert.deepEqual(made.transactions, []);
});

test('repetitions go on under the new name', () => {
  const recurrences = [
    { id: 'r1', record_type: 'transaction', template: row(undefined, 'Food', 'Out') },
    { id: 'r2', record_type: 'transaction', template: row(undefined, 'Home', 'Rent') },
    // An invoice has no category, whatever its template says.
    { id: 'r3', record_type: 'invoice', template: { subject: 'Food' } },
  ];
  const made = reworked(food, { name: 'Meals', icon: food.icon, subcategories: same }, [], recurrences);
  assert.deepEqual(made.recurrences.map((rec) => [rec.id, rec.template.category]), [['r1', 'Meals']]);
  // The one it was made from is not changed in place.
  assert.equal(recurrences[0].template.category, 'Food');
});
