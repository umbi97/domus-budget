// What somebody means to spend in a month, and how it is going. Every expected
// figure is worked out by hand in the comment beside it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, newServer, setClock } from './household.mjs';

const { buildFlows } = await import('../../app/src/core/flows.js');
const {
  changed, daysOf, EVERYTHING, standing, stepMonth, targetId, targetsIn, usual,
} = await import('../../app/src/core/targets.js');

const FOOD = 'c-food';
const HOME = 'c-home';
const categories = [{ id: HOME, name: 'Home' }, { id: FOOD, name: 'Food' }];

const target = (month, cents, category = FOOD, user = '') => ({
  id: targetId(user, category, month),
  user_id: user, category_id: category, month, amount_cents: cents,
});
const NAMES = { [FOOD]: 'Food', [HOME]: 'Home' };
const spent = (date, cents, category = FOOD, over = {}) => ({
  date, amount_cents: cents, direction: 'expense', category_id: category,
  category: NAMES[category] ?? 'Gone', subcategory: 'All',
  // Seven parts to Anna, three to Bruno.
  shares: [{ user_id: 'anna', share_cents: cents * 0.7 },
    { user_id: 'bruno', share_cents: cents * 0.3 }],
  ...over,
});
const flowsOf = (rows, user = '') => buildFlows(rows, [], [], user);

// --- which one counts --------------------------------------------------------

test('a target holds from its month until the next one', () => {
  const rows = [target('2026-03', 40000), target('2026-06', 45000)];
  const food = (month) => targetsIn(rows, '', month).get(FOOD);
  assert.equal(food('2026-02'), undefined);
  assert.equal(food('2026-03'), 40000);
  assert.equal(food('2026-05'), 40000);
  assert.equal(food('2026-06'), 45000);
  assert.equal(food('2027-01'), 45000);
  // In whatever order they are read.
  assert.equal(targetsIn(rows.toReversed(), '', '2027-01').get(FOOD), 45000);
});

test('one that was taken away stays away, and the months before keep it', () => {
  const rows = [target('2026-03', 40000), target('2026-06', 0)];
  assert.deepEqual([...targetsIn(rows, '', '2026-05')], [[FOOD, 40000]]);
  assert.deepEqual([...targetsIn(rows, '', '2026-07')], []);
});

test('the household and each person have their own', () => {
  const rows = [target('2026-03', 40000), target('2026-03', 15000, FOOD, 'anna'),
    target('2026-03', 200000, EVERYTHING)];
  assert.deepEqual([...targetsIn(rows, '', '2026-03')], [[FOOD, 40000], [EVERYTHING, 200000]]);
  assert.deepEqual([...targetsIn(rows, 'anna', '2026-03')], [[FOOD, 15000]]);
  assert.deepEqual([...targetsIn(rows, 'bruno', '2026-03')], []);
});

// --- how it is going ---------------------------------------------------------

const MARCH = [
  spent('2026-02-28', 99900),
  spent('2026-03-01', 10000),
  spent('2026-03-31', 20000),
  spent('2026-03-10', 80000, HOME),
  spent('2026-03-11', 5000, 'c-gone'),
  spent('2026-04-01', 99900),
];

test('what was spent in the month, against each target', () => {
  // Food: 100 + 200 = 300 of 400. Everything: 300 + 800 + 50 = 1150 of 2000,
  // with what is filed under a category that is gone.
  const targets = new Map([[FOOD, 40000], [EVERYTHING, 200000]]);
  const all = standing(targets, flowsOf(MARCH), categories, '2026-03');
  assert.deepEqual(all, [
    { category_id: EVERYTHING, target: 200000, spent: 115000, left: 85000, part: 0.575, filled: 0.575, mark: null },
    { category_id: FOOD, target: 40000, spent: 30000, left: 10000, part: 0.75, filled: 0.75, mark: null },
  ]);
});

test('the categories come in their own order, and one that is gone does not', () => {
  const targets = new Map([[FOOD, 1], ['c-gone', 1], [HOME, 1], [EVERYTHING, 1]]);
  assert.deepEqual(standing(targets, [], categories, '2026-03').map((one) => one.category_id),
    [EVERYTHING, HOME, FOOD]);
});

test('over the target, the bar is what was spent and a mark says where the target was', () => {
  // 300 against 240: 60 over, 125%, and 240 is four fifths of 300.
  const [food] = standing(new Map([[FOOD, 24000]]), flowsOf(MARCH), categories, '2026-03');
  assert.deepEqual([food.left, food.part, food.filled, food.mark], [-6000, 1.25, 1, 0.8]);
});

test('exactly on the target is not over it', () => {
  const [food] = standing(new Map([[FOOD, 30000]]), flowsOf(MARCH), categories, '2026-03');
  assert.deepEqual([food.left, food.filled, food.mark], [0, 1, null]);
});

test('a refund gives back room, and income does not count', () => {
  const rows = [spent('2026-03-01', 10000), spent('2026-03-05', -4000),
    spent('2026-03-06', 70000, FOOD, { direction: 'income' })];
  const of = (list) => standing(new Map([[FOOD, 10000]]), flowsOf(list), categories, '2026-03')[0];
  // 100 − 40 = 60 of 100.
  assert.deepEqual([of(rows).spent, of(rows).left, of(rows).filled], [6000, 4000, 0.6]);
  // More given back than spent: −40, so 140 are left, and the bar is empty.
  assert.deepEqual([of([rows[1]]).left, of([rows[1]]).part, of([rows[1]]).filled], [14000, 0, 0]);
});

test('for one person it is their share', () => {
  // Bruno pays three parts in ten: 90 of the 300 on food, 345 of 1150 in all.
  const targets = new Map([[FOOD, 10000], [EVERYTHING, 40000]]);
  const all = standing(targets, flowsOf(MARCH, 'bruno'), categories, '2026-03');
  assert.deepEqual(all.map((one) => one.spent), [34500, 9000]);
});

test('a renamed category keeps its target', () => {
  const renamed = [{ id: FOOD, name: 'Groceries' }];
  const rows = [spent('2026-03-01', 10000, FOOD, { category: 'Groceries' })];
  assert.equal(standing(new Map([[FOOD, 40000]]), flowsOf(rows), renamed, '2026-03')[0].spent, 10000);
});

test('a month is all of its days', () => {
  assert.deepEqual(daysOf('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.equal(stepMonth('2026-12', 1), '2027-01');
  assert.equal(stepMonth('2027-01', -1), '2026-12');
});

// --- what is spent as a rule -------------------------------------------------

test('usual spending is the average of the three months before', () => {
  const rows = [spent('2026-01-15', 90000), spent('2026-02-15', 30000),
    spent('2026-03-15', 10000), spent('2026-04-15', 20000), spent('2026-04-20', 5000, HOME),
    spent('2026-05-01', 77700)];
  const { months, cents } = usual(flowsOf(rows), '2026-05');
  // February to April. Food: (300 + 100 + 200) / 3. Home: 50 / 3 = 16.67.
  assert.equal(months, 3);
  assert.deepEqual([cents.get(FOOD), cents.get(HOME), cents.get(EVERYTHING)], [20000, 1667, 21667]);
});

test('a budget younger than that is averaged over the months it has', () => {
  const rows = [spent('2026-04-15', 20000), spent('2026-03-20', 10000), spent('2026-05-01', 100)];
  const { months, cents } = usual(flowsOf(rows), '2026-05');
  assert.deepEqual([months, cents.get(FOOD)], [2, 15000]);
  const first = usual(flowsOf([rows[2]]), '2026-05');
  assert.deepEqual([first.months, first.cents.size], [0, 0]);
  assert.equal(usual([], '2026-05').months, 0);
  // A salary from before anybody wrote down an expense says nothing about them.
  const salary = spent('2026-02-27', 200000, HOME, { direction: 'income' });
  assert.equal(usual(flowsOf([salary, ...rows]), '2026-05').months, 2);
});

test('a month in which nothing was spent counts all the same', () => {
  // 300 in February, nothing in March and April: 100 a month.
  const { months, cents } = usual(flowsOf([spent('2026-02-15', 30000)]), '2026-05');
  assert.deepEqual([months, cents.get(FOOD)], [3, 10000]);
});

// --- changing them -----------------------------------------------------------

test('only what somebody changed is written, from this month on', () => {
  const was = new Map([[FOOD, 40000], [HOME, 90000]]);
  assert.deepEqual(changed(was, new Map([[HOME, 90000], [FOOD, 45000]]), 'anna', '2026-06'), [{
    id: 'target:anna:c-food:2026-06', user_id: 'anna', category_id: FOOD, month: '2026-06', amount_cents: 45000,
  }]);
  // Left empty: none from now on.
  assert.deepEqual(changed(was, new Map([[HOME, 90000]]), '', '2026-06').map((row) => [row.id, row.amount_cents]),
    [['target::c-food:2026-06', 0]]);
  // Set for the first time, for everything.
  assert.deepEqual(changed(was, new Map([...was, [EVERYTHING, 200000]]), '', '2026-06')
    .map((row) => [row.id, row.amount_cents]), [['target:::2026-06', 200000]]);
  assert.deepEqual(changed(was, was, '', '2026-06'), []);
});

// --- between devices ---------------------------------------------------------

const set = (device, row) => device.db.putLocal('targets', { ...row, deleted: 0 });
const held = async (device) => (await device.replica.readReplica()).targets
  .map((row) => [row.id, row.amount_cents]);

test('two devices that set the same target end up with one', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  const laptop = await newDevice(server, 'laptop');
  setClock('2026-06-01T10:00:00Z');
  await set(phone, target('2026-06', 40000));
  setClock('2026-06-01T10:05:00Z');
  await set(laptop, target('2026-06', 45000));
  await set(laptop, target('2026-06', 90000, HOME));
  await phone.sync.syncNow();
  await laptop.sync.syncNow();
  await phone.sync.syncNow();
  assert.deepEqual(await held(phone), [['target::c-food:2026-06', 45000], ['target::c-home:2026-06', 90000]]);
  assert.deepEqual(await held(laptop), await held(phone));
});

test('targets set while this device had no place for them arrive once it is updated', async () => {
  setClock('2026-06-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await phone.db.putLocal('users', { id: 'u1', name: 'Anna', deleted: 0 });
  server.store('targets', { ...target('2026-06', 40000), deleted: 0, updated_at: '2026-06-01T10:00:00.000Z' });
  await phone.sync.syncNow();
  await phone.state();   // the page has finished with its database
  phone.profile.goBackTo(3, { without: ['targets'] });   // as 1.5.0 leaves it
  await phone.reopen();
  assert.deepEqual(await held(phone), []);
  await phone.sync.syncNow();
  assert.deepEqual(await held(phone), [['target::c-food:2026-06', 40000]]);
  assert.equal((await phone.db.getAll('users')).length, 1);
});
