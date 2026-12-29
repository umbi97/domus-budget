// The periods the statistics are read over, and what they are compared with.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { PRESETS, periodOf, periodBefore, change } = await import(
  '../../app/src/core/periods.js');
const { gridBetween } = await import('../../app/src/core/buckets.js');

const TODAY = '2026-03-10';
const days = ({ from, to }) => (Date.parse(to) - Date.parse(from)) / 86400000 + 1;

test('a period of so many days has that many, today included', () => {
  assert.deepEqual(periodOf('7d', null, TODAY), { from: '2026-03-04', to: TODAY });
  assert.equal(days(periodOf('30d', null, TODAY)), 30);
  assert.equal(days(periodOf('90d', null, TODAY)), 90);
  assert.equal(days(periodOf('12m', null, TODAY)), 365);
});

test('this year stops today, and last year is all of it', () => {
  assert.deepEqual(periodOf('ytd', null, TODAY), { from: '2026-01-01', to: TODAY });
  assert.deepEqual(periodOf('prev', null, TODAY), { from: '2025-01-01', to: '2025-12-31' });
});

test('dates chosen by hand are used as they are, once there are any', () => {
  const custom = { from: '2026-01-15', to: '2026-02-14' };
  assert.deepEqual(periodOf('custom', custom, TODAY), custom);
  assert.equal(days(periodOf('custom', null, TODAY)), 30);
});

test('days are compared with as many days just before them', () => {
  for (const preset of ['7d', '30d', '90d', '12m']) {
    const period = periodOf(preset, null, TODAY);
    const before = periodBefore(preset, period);
    assert.equal(days(before), days(period), preset);
    assert.equal((Date.parse(period.from) - Date.parse(before.to)) / 86400000, 1, preset);
  }
});

test('a calendar year is compared with the same days of the one before', () => {
  assert.deepEqual(periodBefore('ytd', periodOf('ytd', null, TODAY)),
    { from: '2025-01-01', to: '2025-03-10' });
  assert.deepEqual(periodBefore('prev', periodOf('prev', null, TODAY)),
    { from: '2024-01-01', to: '2024-12-31' });
});

test('the 29th of February is compared with all of the February before', () => {
  // There is no such day in 2023, and dates are compared as text: every day up
  // to the 28th comes before it, and the 1st of March after.
  const { to } = periodBefore('ytd', { from: '2024-01-01', to: '2024-02-29' });
  assert.ok('2023-02-28' <= to);
  assert.ok('2023-03-01' > to);
});

test('there is no percentage of nothing', () => {
  assert.equal(change(150, 100), 0.5);
  assert.equal(change(50, 100), -0.5);
  assert.equal(change(100, 0), null);
  // From 100 in the red to 50 in the red is an improvement.
  assert.equal(change(-50, -100), 0.5);
});

test('a chart never has more columns than can be read', () => {
  const grid = (from, to) => {
    const { granularity, keys } = gridBetween(from, to);
    return [granularity, keys.length];
  };
  assert.deepEqual(grid('2026-03-04', '2026-03-10'), ['month', 1]);
  assert.deepEqual(grid('2025-01-01', '2026-06-30'), ['month', 18]);
  assert.deepEqual(grid('2025-01-01', '2026-07-01'), ['quad', 5]);
  assert.deepEqual(grid('2024-01-01', '2026-12-31'), ['quad', 9]);
  assert.deepEqual(grid('2024-01-01', '2027-01-01'), ['year', 4]);
});

test('every period offered can be charted and compared', () => {
  for (const preset of PRESETS) {
    const period = periodOf(preset, null, TODAY);
    assert.ok(period.from <= period.to, preset);
    assert.ok(gridBetween(period.from, period.to).keys.length, preset);
    assert.ok(periodBefore(preset, period).to < period.to, preset);
  }
});
