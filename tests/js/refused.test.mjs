// The wording of a refusal, and the two limits that keep the app from asking
// for one in the first place.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { refusalText } = await import('../../app/src/old/views/refused.js');
const { parseAmount, evaluateAmount, MAX_AMOUNT_CENTS } = await import(
  '../../app/src/core/formula.js');
const { choicesIncluding } = await import('../../app/src/core/taxonomy.js');

test('a refusal is explained by its reason, not always by the invoice number', () => {
  assert.match(refusalText('invoice_number_conflict'), /invoice number/);
  assert.match(refusalText('invalid amount_cents'), /amount/);
  assert.match(refusalText('invalid payment_date'), /date/);
  assert.match(refusalText('unknown table'), /Update the server/);
  // Unforeseen reasons are passed on rather than hidden.
  assert.match(refusalText('something new'), /something new/);
});

test('an amount too large to store is not accepted by the field', () => {
  assert.equal(parseAmount('9999999999.99'), MAX_AMOUNT_CENTS);
  assert.equal(parseAmount('10000000000'), null);
  assert.equal(parseAmount('99999999999999999'), null);
  // Reached by a formula, and on the negative side, as well.
  assert.equal(parseAmount('9999999999*100'), null);
  assert.equal(parseAmount('-10000000000'), null);
});

test('too large and malformed can be told apart', () => {
  assert.notEqual(evaluateAmount('10000000000'), null);
  assert.equal(evaluateAmount('12+'), null);
});

test('an entry keeps offering a category that is no longer in the list', () => {
  assert.deepEqual(choicesIncluding(['Food', 'Home'], 'Hobbies'), [
    { name: 'Food', missing: false },
    { name: 'Home', missing: false },
    { name: 'Hobbies', missing: true },
  ]);
});

test('a category still in the list is offered once', () => {
  assert.deepEqual(choicesIncluding(['Food'], 'Food'), [{ name: 'Food', missing: false }]);
  assert.deepEqual(choicesIncluding(['Food'], undefined), [{ name: 'Food', missing: false }]);
});
