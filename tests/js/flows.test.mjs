// The figures on the Statistics screen: what counts, what adds up to what, and
// which days a chart by month covers. Every expected figure is worked out by
// hand in the comment beside it.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildFlows, flowsBetween, sumBy, byCategory, chartWindow, bucketize,
} = await import('../../app/src/core/flows.js');
const { axisTicks } = await import('../../app/src/old/charts.js');

const TODAY = '2026-12-29';
const LAST_30_DAYS = { from: '2026-11-30', to: TODAY };

const entry = (date, cents, over = {}) => ({
  date, amount_cents: cents, direction: 'expense', category: 'Food',
  subcategory: 'Groceries',
  shares: [{ user_id: 'anna', share_cents: Math.ceil(cents / 2) },
    { user_id: 'bruno', share_cents: Math.floor(cents / 2) }],
  ...over,
});
const income = (date, cents, over = {}) => entry(date, cents,
  { direction: 'income', category: 'Work', subcategory: 'Salary', ...over });
const invoice = (paid, cents, user = 'anna') =>
  ({ payment_date: paid, amount_cents: cents, user_id: user });
const contract = invoice;

// --- what counts ------------------------------------------------------------

test('an invoice is income on the day it is paid, and not before', () => {
  const flows = buildFlows([], [invoice('2026-12-05', 100000),
    invoice(null, 50000)], []);
  assert.equal(sumBy(flows, 'income'), 100000);
  assert.equal(flows[0].date, '2026-12-05');
});

test('one person counts their share, and their own invoices', () => {
  const flows = buildFlows([entry('2026-12-01', 1001)],
    [invoice('2026-12-05', 100000, 'anna'), invoice('2026-12-06', 70000, 'bruno')],
    [contract('2026-12-07', 30000, 'bruno')], 'bruno');
  assert.equal(sumBy(flows, 'expense'), 500);        // half of 10.01, the odd
  assert.equal(sumBy(flows, 'income'), 100000);      // cent is Anna's; 700 + 300
});

// --- by category ------------------------------------------------------------

test('income by category adds up to the income, invoices included', () => {
  // 2000.00 of salary, 1000.00 invoiced, 300.00 from a contract: 3300.00.
  const flows = buildFlows([income('2026-12-01', 200000)],
    [invoice('2026-12-05', 100000)], [contract('2026-12-07', 30000)]);
  const groups = byCategory(flows, 'income');
  assert.deepEqual([...groups.values()].map((g) => [g.source, g.cents]),
    [['transaction', 200000], ['invoice', 100000], ['contract', 30000]]);
  const total = [...groups.values()].reduce((s, g) => s + g.cents, 0);
  assert.equal(total, sumBy(flows, 'income'));
});

test('a category somebody called "invoice" is not the invoices', () => {
  const flows = buildFlows(
    [income('2026-12-01', 5000, { category: 'invoice' })],
    [invoice('2026-12-05', 100000)], []);
  const groups = byCategory(flows, 'income');
  assert.equal(groups.size, 2);
  assert.equal(groups.get('invoice').cents, 100000);
  assert.equal(groups.get('category:invoice').cents, 5000);
});

test('subcategories add up to their category', () => {
  const groups = byCategory(buildFlows([
    entry('2026-12-01', 1000), entry('2026-12-02', 500),
    entry('2026-12-03', 250, { subcategory: 'Restaurants' }),
  ], [], []), 'expense');
  const food = groups.get('category:Food');
  assert.equal(food.cents, 1750);
  assert.deepEqual([...food.subcategories], [['Groceries', 1500],
    ['Restaurants', 250]]);
});

// --- whole months -----------------------------------------------------------

test('a month in a chart is the whole month, not the days the period cut', () => {
  // Rent of 850.00 on the 1st of each month and 100.00 on 30 November. The last
  // thirty days hold one day of November; the chart has to show all of it.
  const flows = buildFlows([entry('2026-11-01', 85000),
    entry('2026-11-30', 10000), entry('2026-12-01', 85000)], [], []);
  const window = chartWindow(LAST_30_DAYS, 'month', { today: TODAY });
  assert.deepEqual(window.keys, ['2026-11', '2026-12']);
  assert.equal(window.from, '2026-11-01');
  assert.equal(window.to, TODAY);
  const buckets = bucketize(flows, window, 'month', { today: TODAY });
  assert.deepEqual(buckets.map((b) => b.expense), [95000, 85000]);
  assert.deepEqual(buckets.map((b) => b.incomplete), [false, true]);

  // The period itself is untouched: 100.00 + 850.00.
  assert.equal(sumBy(flowsBetween(flows, LAST_30_DAYS), 'expense'), 95000);
});

test('twelve months are twelve bars', () => {
  const window = chartWindow({ from: '2025-12-30', to: TODAY }, 'month',
    { lastMonths: 12, today: TODAY });
  assert.equal(window.keys.length, 12);
  assert.equal(window.keys[0], '2026-01');
  assert.equal(window.from, '2026-01-01');
});

test('a period of whole months is charted exactly as chosen', () => {
  const year = { from: '2025-01-01', to: '2025-12-31' };
  const { from, to, keys } = chartWindow(year, 'month', { today: TODAY });
  assert.deepEqual({ from, to }, year);
  assert.equal(keys.length, 12);
});

test('four-month periods and years are whole as well', () => {
  const quads = chartWindow(LAST_30_DAYS, 'quad', { today: TODAY });
  assert.deepEqual([quads.from, quads.to], ['2026-09-01', TODAY]);
  const past = chartWindow({ from: '2026-03-10', to: '2026-05-20' }, 'quad',
    { today: TODAY });
  assert.deepEqual([past.from, past.to], ['2026-01-01', '2026-08-31']);
  const years = chartWindow({ from: '2025-06-01', to: TODAY }, 'year',
    { today: TODAY });
  assert.deepEqual([years.from, years.to], ['2025-01-01', TODAY]);
});

test('what is dated later counts only if the period reaches it', () => {
  const later = [entry('2026-12-31', 5000)];
  const flows = buildFlows(later, [], []);
  const now = chartWindow(LAST_30_DAYS, 'month', { today: TODAY });
  assert.equal(bucketize(flows, now, 'month', { today: TODAY })[1].expense, 0);

  const ahead = chartWindow({ from: '2026-12-01', to: '2027-01-15' }, 'month',
    { today: TODAY });
  assert.equal(ahead.to, '2027-01-31');
  const buckets = bucketize(flows, ahead, 'month', { today: TODAY });
  assert.equal(buckets[0].expense, 5000);
  assert.deepEqual(buckets.map((b) => b.incomplete), [true, true]);
});

// --- the scale of a chart ---------------------------------------------------

test('a month in deficit gets room under zero', () => {
  // Between -420.00 and 1850.00, in cents: steps of 500.00.
  assert.deepEqual(axisTicks([185000, 120000, -42000]),
    [-50000, 0, 50000, 100000, 150000, 200000]);
  // Spending more than comes in every single month.
  assert.deepEqual(axisTicks([-90000, -20000]),
    [-100000, -80000, -60000, -40000, -20000, 0]);
});

test('without a deficit the axis starts at zero', () => {
  assert.deepEqual(axisTicks([90000, 0]),
    [0, 20000, 40000, 60000, 80000, 100000]);
});

test('every value has a place on the axis, whatever the size', () => {
  for (const values of [[1], [-1], [3, -7], [99999999999, -1], [0.4],
    [123456, -654321], [250, 250], [1000001, -1000001]]) {
    const ticks = axisTicks(values);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${values}: ${ticks}`);
    assert.ok(ticks[0] <= Math.min(0, ...values), `${values}: ${ticks}`);
    assert.ok(ticks[ticks.length - 1] >= Math.max(0, ...values),
      `${values}: ${ticks}`);
    assert.ok(ticks.includes(0), `${values}: ${ticks}`);
  }
  assert.deepEqual(axisTicks([0, 0]), [0, 1]);
});
