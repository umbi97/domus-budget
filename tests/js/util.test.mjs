// Splitting money between people, and the date arithmetic recurrences ride on.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  splitEqually, addDays, addMonths, daysBetween, daysInMonth, formatMoney, formatPercent,
} = await import('../../app/src/core/util.js');

const sum = (shares) => shares.reduce((a, s) => a + s.share_cents, 0);

test('an equal split always sums back to the amount', () => {
  for (const amount of [0, 1, 2, 100, 999, 1000, 1234, 100000]) {
    for (const n of [1, 2, 3, 4, 7]) {
      const ids = Array.from({ length: n }, (_, i) => `u${i}`);
      assert.equal(sum(splitEqually(amount, ids)), amount,
        `${amount} across ${n}`);
    }
  }
});

test('the remainder cents go to the first people, one each', () => {
  const shares = splitEqually(100, ['a', 'b', 'c']); // 33.33 each, 1 cent over
  assert.deepEqual(shares.map((s) => s.share_cents), [34, 33, 33]);
  assert.deepEqual(shares.map((s) => s.user_id), ['a', 'b', 'c']);
});

test('a negative amount splits the same way, in the same direction', () => {
  const shares = splitEqually(-100, ['a', 'b', 'c']);
  assert.equal(sum(shares), -100);
  assert.deepEqual(shares.map((s) => s.share_cents), [-34, -33, -33]);
});

test('one person gets the whole amount', () => {
  assert.deepEqual(splitEqually(1234, ['solo']),
    [{ user_id: 'solo', share_cents: 1234 }]);
});

test('a month step clamps instead of overflowing', () => {
  // The reason this is not `setMonth`: 31 Jan + 1 month must not be 3 March,
  // or a monthly recurrence started on the 31st drifts forward for ever.
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29'); // leap year
  assert.equal(addMonths('2026-03-31', 1), '2026-04-30');
  assert.equal(addMonths('2026-01-15', 1), '2026-02-15');
});

test('month steps cross years in both directions', () => {
  assert.equal(addMonths('2026-12-01', 1), '2027-01-01');
  assert.equal(addMonths('2026-01-01', -1), '2025-12-01');
  assert.equal(addMonths('2026-06-15', 12), '2027-06-15');
});

test('day steps cross months and years', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-01-01', 0), '2026-01-01');
});

test('February knows about leap years', () => {
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2000, 2), 29); // divisible by 400
  assert.equal(daysInMonth(1900, 2), 28); // divisible by 100 but not 400
});

test('days are counted across the changes of the clock', () => {
  assert.equal(daysBetween('2026-01-01', '2026-01-01'), 0);
  assert.equal(daysBetween('2025-01-01', '2026-01-01'), 365);
  assert.equal(daysBetween('2024-01-01', '2025-01-01'), 366);
  // Spring and autumn, when a day has 23 hours or 25.
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(daysBetween('2026-10-24', '2026-10-26'), 2);
  assert.equal(daysBetween('2026-01-02', '2026-01-01'), -1);
});

test('a percentage below zero has the minus sign amounts have', () => {
  assert.equal(formatPercent(-0.125), `−${formatPercent(0.125)}`);
  assert.ok(formatMoney(-100).includes('−'));
  assert.equal(formatPercent(NaN), formatPercent(0));
});
