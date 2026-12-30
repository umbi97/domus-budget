// An expense, an income or a refund: how each is told from the row that is
// stored, and what is stored for it.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { kindOf, sizeOf, stored } = await import('../../app/src/core/kinds.js');

test('a refund is an expense below zero, on every device that reads it', () => {
  assert.deepEqual(stored('refund', 3000), { direction: 'expense', amount_cents: -3000 });
  assert.deepEqual(stored('expense', 3000), { direction: 'expense', amount_cents: 3000 });
  assert.deepEqual(stored('income', 3000), { direction: 'income', amount_cents: 3000 });
});

test('what is stored is read back as what was chosen and typed', () => {
  for (const kind of ['expense', 'income', 'refund']) {
    const row = stored(kind, 1999);
    assert.equal(kindOf(row), kind);
    assert.equal(sizeOf(row), 1999);
  }
});

test('an income is never a refund, whatever its amount', () => {
  assert.equal(kindOf({ direction: 'income', amount_cents: -500 }), 'income');
  // Written by something other than the app: nothing was given back.
  assert.equal(kindOf({ direction: 'expense', amount_cents: 0 }), 'expense');
});
