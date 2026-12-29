// A category changes its name, and every entry filed under it follows.
//
// Which category an entry is filed under is decided here and on the server, and
// the two have to agree: tests/filing-cases.json is what both are held to.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newDevice, newServer, setClock } from './household.mjs';

const {
  filed, filedUnder, placer, reworked,
} = await import('../../app/src/core/categories.js');

const shared = JSON.parse(await readFile(new URL('../filing-cases.json', import.meta.url), 'utf8'));
const LABELS = ['category_id', 'category', 'subcategory_id', 'subcategory'];
const labelled = (labels) => Object.fromEntries(LABELS.map((field, i) => [field, labels[i]]));
const labels = (entry) => LABELS.map((field) => entry[field]);

// --- the rule --------------------------------------------------------------

const live = shared.categories.filter((one) => !one.deleted);
for (const { it, entry, placed } of shared.cases) {
  test(`placing an entry ${it}`, () => {
    assert.deepEqual(labels(placer(live)(labelled(entry))), placed);
  });
}

test('the starting set, which nobody has stored yet, gives no ids', () => {
  const entry = { category: 'Food', subcategory: 'Bar' };
  assert.equal(placer([{ id: null, name: 'Food', subcategories: ['Bar'] }])(entry), entry);
});

// --- saving ----------------------------------------------------------------

test('a form knows names, and what it saves gets the ids', () => {
  const values = { category: 'Food', subcategory: 'Bar', amount_cents: 100 };
  assert.deepEqual(filed('transactions', values, null, live), {
    amount_cents: 100, ...labelled(['food', 'Food', 'bar', 'Bar']),
  });
  const repetition = { record_type: 'transaction', template: values };
  assert.equal(filed('recurrences', repetition, null, live).template.category_id, 'food');
  const invoices = { record_type: 'invoice', template: {} };
  assert.equal(filed('recurrences', invoices, null, live), invoices);
  assert.equal(filed('invoices', values, null, live), values);
});

test('an entry saved again stays where it was, also under a name two categories have', () => {
  const existing = labelled(['b-pets', 'Pets', 'vet-b', 'Vet']);
  assert.deepEqual(labels(filed('transactions', { category: 'Pets', subcategory: 'Vet' }, existing, live)),
    labels(existing));
  // Moved to another category, it does not take the old ids along.
  assert.deepEqual(labels(filed('transactions', { category: 'Home', subcategory: 'Bar' }, existing, live)),
    ['home', 'Home', 'homebar', 'Bar']);
});

test('an entry opened before its category was renamed stays in it', () => {
  const existing = labelled(['b-pets', 'Animals', 'vet-b', 'Doctor']);
  assert.deepEqual(labels(filed('transactions', { category: 'Pets', subcategory: 'Vet' }, existing, live)),
    ['b-pets', 'Pets', 'vet-b', 'Vet']);
});

test('an entry whose category is gone keeps saying which it was', () => {
  const existing = labelled(['gone', 'Gifts', 'gift', 'Birthday']);
  const values = { category: 'Gifts', subcategory: 'Birthday' };
  assert.deepEqual(labels(filed('transactions', values, existing, live)), labels(existing));
});

// --- what changing a category writes ---------------------------------------

const food = {
  id: 'k1', name: 'Food', icon: '🛒', sort_order: 3, subcategories: ['Shop', 'Out', 'Bar'],
};
const withIds = { ...food, parts: food.subcategories.map((name) => ({ id: `p-${name}`, name })) };
const same = food.subcategories.map((name) => ({ id: `p-${name}`, was: name, name }));
const row = (id, category, subcategory) => ({
  id, category_id: category === 'Food' ? 'k1' : 'k2', category, subcategory, amount_cents: 100,
});
const rows = [row('a', 'Food', 'Shop'), row('b', 'Food', 'Out'), row('c', 'Home', 'Shop')];
const names = (list) => list.map((one) => `${one.id}:${one.category}/${one.subcategory}`);

test('entries are counted under a category, or under one part of it', () => {
  assert.equal(filedUnder(rows, food), 2);
  assert.equal(filedUnder(rows, food, 'Out'), 1);
  assert.equal(filedUnder(rows, food, 'Bar'), 0);
  // Not those of another one with the same name.
  assert.equal(filedUnder(rows, { ...food, id: 'k9' }), 0);
});

test('where subcategories have ids, changing names writes the category and nothing else', () => {
  const parts = [{ ...same[0], name: 'Groceries' }, ...same.slice(1), { was: null, name: 'Gifts' }];
  const made = reworked(withIds, { name: 'Meals', icon: '🍽', parts }, rows, []);
  assert.equal(made.category.name, 'Meals');
  assert.deepEqual(made.category.subcategories, ['Groceries', 'Out', 'Bar', 'Gifts']);
  assert.deepEqual(made.category.parts.map((one) => one.name), made.category.subcategories);
  assert.deepEqual(made.category.parts.slice(0, 3).map((one) => one.id), ['p-Shop', 'p-Out', 'p-Bar']);
  assert.match(made.category.parts[3].id, /^[0-9a-f-]{36}$/);
  assert.deepEqual([made.transactions, made.recurrences], [[], []]);
  // How many go by another name is still what the household is told.
  assert.equal(made.count, 2);
});

test('without ids, a new name is written on every entry under the old one, and no other', () => {
  const made = reworked(food, { name: 'Meals', icon: '🍽', parts: same }, rows, []);
  assert.deepEqual(made.category, { ...food, name: 'Meals', icon: '🍽' });
  assert.deepEqual(names(made.transactions), ['a:Meals/Shop', 'b:Meals/Out']);
  assert.equal(made.count, 2);
  // The rest of the entry is left as it was.
  assert.equal(made.transactions[0].amount_cents, 100);
});

test('without ids, a subcategory renamed touches only what is under it', () => {
  const parts = [{ was: 'Shop', name: 'Groceries' }, ...same.slice(1)];
  const made = reworked(food, { name: 'Food', icon: food.icon, parts }, rows, []);
  assert.deepEqual(made.category.subcategories, ['Groceries', 'Out', 'Bar']);
  // "Shop" exists under Home as well, and that one is not this one.
  assert.deepEqual(names(made.transactions), ['a:Food/Groceries']);
});

test('without ids, two subcategories can take each other’s name', () => {
  const parts = [{ was: 'Shop', name: 'Out' }, { was: 'Out', name: 'Shop' }];
  const made = reworked(food, { name: 'Food', icon: food.icon, parts }, rows, []);
  assert.deepEqual(names(made.transactions), ['a:Food/Out', 'b:Food/Shop']);
});

test('a new icon, order or subcategory concerns no entry', () => {
  const parts = [...same].reverse().concat({ was: null, name: 'Gifts' });
  for (const category of [food, withIds]) {
    const made = reworked(category, { name: 'Food', icon: '🍎', parts }, rows, []);
    assert.deepEqual(made.category.subcategories, ['Bar', 'Out', 'Shop', 'Gifts']);
    assert.deepEqual([made.transactions, made.count], [[], 0]);
  }
});

test('without ids, repetitions go on under the new name', () => {
  const recurrences = [
    { id: 'r1', record_type: 'transaction', template: row(undefined, 'Food', 'Out') },
    { id: 'r2', record_type: 'transaction', template: row(undefined, 'Home', 'Rent') },
    // An invoice has no category, whatever its template says.
    { id: 'r3', record_type: 'invoice', template: { subject: 'Food' } },
  ];
  const made = reworked(food, { name: 'Meals', icon: food.icon, parts: same }, [], recurrences);
  assert.deepEqual(made.recurrences.map((rec) => [rec.id, rec.template.category]), [['r1', 'Meals']]);
  // The one it was made from is not changed in place.
  assert.equal(recurrences[0].template.category, 'Food');
});

// --- on two devices --------------------------------------------------------

const START = '2026-01-01T00:00:00.000Z';
const meta = { created_at: START, updated_at: START, deleted: 0, device_id: 'server' };
const category = {
  id: 'k1', name: 'Food', icon: '', sort_order: 0, subcategories: ['Shop', 'Out'], ...meta,
};
const entry = {
  id: 't1', date: '2026-12-01', amount_cents: 1000, direction: 'expense', subject: 'Market', description: '',
  category: 'Food', subcategory: 'Shop', shares: [{ user_id: 'u1', share_cents: 1000 }], ...meta,
};
const rent = {
  id: 'r1', record_type: 'transaction', frequency: 'monthly', start_date: '2026-12-05', end_date: null,
  resume_date: null, active: 1, ...meta,
  template: { amount_cents: 500, direction: 'expense', category: 'Food', subcategory: 'Out', user_ids: ['u1'] },
};

/** A server with one category, an entry and a repetition, and two devices. */
async function household({ filesById = true } = {}) {
  setClock('2026-12-10T10:00:00Z');
  const server = newServer();
  server.filesById = filesById;
  server.store('users', { id: 'u1', name: 'Ada', ...meta });
  server.store('categories', category);
  server.store('transactions', entry);
  server.store('recurrences', rent);
  const phone = await newDevice(server, 'phone');
  const tablet = await newDevice(server, 'tablet');
  await syncAll(phone, tablet);
  return { server, phone, tablet };
}

async function syncAll(...devices) {
  for (const device of devices) await device.sync.syncNow();
}

/** What the sheet of a category does with a new name for it, or for a part. */
async function rename(device, name, partNames = {}) {
  const { categories, transactions, recurrences } = await device.replica.readReplica();
  const [one] = categories;
  const parts = (one.parts ?? one.subcategories.map((part) => ({ name: part })))
    .map((part) => ({ ...part, was: part.name, name: partNames[part.name] ?? part.name }));
  const next = reworked(one, { name, icon: '', parts }, transactions, recurrences);
  for (const changed of next.transactions) await device.db.putLocal('transactions', changed);
  for (const changed of next.recurrences) await device.db.putLocal('recurrences', changed);
  await device.db.putLocal('categories', next.category);
}

async function correct(device, cents) {
  const { transactions: [one] } = await device.replica.readReplica();
  await device.db.putLocal('transactions', {
    ...one, amount_cents: cents, shares: [{ user_id: 'u1', share_cents: cents }],
  });
}

const shown = async (device) => {
  const { transactions, recurrences } = await device.replica.readReplica();
  return [...transactions.map((one) => `${one.amount_cents} ${one.category}/${one.subcategory}`),
    `${recurrences[0].template.category}/${recurrences[0].template.subcategory}`];
};

for (const first of ['the correction', 'the rename']) {
  test(`a rename and a correction made apart are both kept: first ${first}`, async () => {
    const { phone, tablet } = await household();
    const steps = [() => correct(tablet, 2500), () => rename(phone, 'Meals', { Shop: 'Groceries' })];
    if (first === 'the rename') steps.reverse();
    await steps[0]();
    setClock('2026-12-10T10:01:00Z');
    await steps[1]();
    await syncAll(phone, tablet, phone, tablet);
    for (const device of [phone, tablet]) {
      assert.deepEqual(await shown(device), ['2500 Meals/Groceries', 'Meals/Out']);
    }
  });
}

test('a new name shows at once, with nothing but the category to send', async () => {
  const { server, phone } = await household();
  server.online = false;
  await rename(phone, 'Meals', { Out: 'Eating out' });
  assert.deepEqual(await shown(phone), ['1000 Meals/Shop', 'Meals/Eating out']);
  assert.deepEqual((await phone.db.pendingChanges()).map((one) => one.table), ['categories']);
  // The file for elsewhere says the same as the screen.
  const dump = await phone.exports.exportBudget();
  assert.equal(dump.transactions[0].category, 'Meals');
  assert.equal(dump.recurrences[0].template.subcategory, 'Eating out');
});

test('what a repetition registers is filed like the repetition', async () => {
  const { server, phone, tablet } = await household();
  await rename(phone, 'Meals');
  await phone.recurring.materializeDue();
  await syncAll(phone, tablet);
  const generated = server.row('transactions', 'r1:2026-12-05');
  assert.deepEqual(labels(generated), ['k1', 'Meals', 'k1:Out', 'Out']);
  assert.deepEqual((await shown(tablet)).toSorted(), ['1000 Meals/Shop', '500 Meals/Out', 'Meals/Out']);
});

test('a server from before there were ids is sent every entry renamed', async () => {
  const { phone, tablet } = await household({ filesById: false });
  await rename(phone, 'Meals', { Shop: 'Groceries' });
  assert.deepEqual((await phone.db.pendingChanges()).map((one) => one.table).toSorted(),
    ['categories', 'recurrences', 'transactions']);
  await syncAll(phone, tablet);
  assert.deepEqual(await shown(tablet), ['1000 Meals/Groceries', 'Meals/Out']);
});

test('when the server is updated, a device asks for everything once, and has the ids', async () => {
  const { server, phone } = await household({ filesById: false });
  assert.equal((await phone.db.getById('categories', 'k1')).parts, undefined);
  server.update();
  server.requests.length = 0;
  await phone.sync.syncNow();
  await phone.sync.syncNow();
  assert.deepEqual(server.requests.map((one) => one.last_seq === 0), [false, true, false]);
  assert.equal((await phone.db.getById('categories', 'k1')).parts.length, 2);
  assert.deepEqual(labels(await phone.db.getById('transactions', 't1')), ['k1', 'Food', 'k1:Shop', 'Shop']);
  // And from here on a new name is one row.
  await rename(phone, 'Meals');
  assert.deepEqual((await phone.db.pendingChanges()).map((one) => one.table), ['categories']);
});

test('a device that is new asks for everything only the first time', async () => {
  const { server } = await household();
  server.requests.length = 0;
  const third = await newDevice(server, 'third');
  await syncAll(third, third);
  assert.deepEqual(server.requests.map((one) => one.last_seq === 0), [true, false]);
});

test('an app closed halfway through asks for everything again', async () => {
  const { server, phone } = await household({ filesById: false });
  server.update();
  server.requests.length = 0;
  server.onRequest = () => { if (server.requests.length === 2) server.online = false; };
  await phone.sync.syncNow();
  await phone.reopen();
  server.online = true;
  server.onRequest = null;
  await phone.sync.syncNow();
  assert.deepEqual(server.requests.map((one) => one.last_seq === 0), [false, true, true]);
  assert.equal((await phone.db.getById('categories', 'k1')).parts.length, 2);
});
