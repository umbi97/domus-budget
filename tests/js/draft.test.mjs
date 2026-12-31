// A new entry left half typed, read back against the budget as it is now.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { fitting, isBlank, VERSION } = await import('../../app/src/core/draft.js');
const { divide, splitBy } = await import('../../app/src/core/split.js');

const budget = {
  users: [{ id: 'ann' }, { id: 'bo' }],
  categories: [{
    id: 'c-food', name: 'Food', subcategories: ['Shop', 'Out'], parts: [{ id: 'p-shop', name: 'Shop' }, { id: 'p-out', name: 'Out' }],
  }],
  assets: [{ id: 'fund', closed: 0 }, { id: 'old', closed: 1 }],
};
const filing = { category: 'Food', subcategory: 'Shop', category_id: 'c-food', subcategory_id: 'p-shop' };
const draft = (forms = {}, more = {}) => ({
  version: VERSION, since: '2026-12-31T10:00:00.000Z', separator: '.', kind: 'expense', text: '12.50+3',
  step: 'details', opened: true, forms, ...more,
});
const read = (forms, now = budget, more = {}) => fitting(draft(forms, more), now, '.').forms;

test('it comes back as it was', () => {
  const one = draft({
    transaction: {
      date: '2026-12-30', subject: 'Corner shop', description: '', filing, people: ['ann', 'bo'],
      split: { how: 'equal', typed: {}, weights: {} }, repeat: { frequency: 'none', end: '' },
    },
    invoice: { person: 'bo', issued: '2026-12-30', number: '7' },
    operation: { asset: 'fund', quantity: '1.5', fees: '', inLedger: false },
  });
  assert.deepEqual(fitting(one, budget, '.'), one);
});

test('nothing typed is no draft, and neither is one of another version', () => {
  assert.equal(isBlank({ text: '  ', forms: {} }), true);
  assert.equal(isBlank({ text: '', forms: { invoice: {} } }), false);
  for (const none of [null, undefined, draft({}, { text: '' }), draft({}, { version: 99 }), {}]) {
    assert.equal(fitting(none, budget, '.'), null);
  }
});

test('the comma of one language is not that of another', () => {
  const typed = draft({
    transaction: { people: ['ann', 'bo'], split: { how: 'amounts', typed: { ann: '1.234,50' }, weights: {} } },
    operation: { asset: 'fund', quantity: '1,234', fees: '2,50' },
  }, { separator: ',', text: '1,234+2.000' });
  const now = fitting(typed, budget, '.');
  assert.equal(now.text, '1.234+2,000');
  assert.equal(now.separator, '.');
  assert.equal(now.forms.operation.quantity, '1.234', 'one and a bit, not a thousand');
  assert.equal(now.forms.operation.fees, '2.50');
  assert.equal(now.forms.transaction.split.typed.ann, '1,234.50');
  assert.equal(fitting(typed, budget, ',').text, '1,234+2.000', 'the same language: untouched');
});

test('somebody who has left is not among the people', () => {
  const split = { how: 'amounts', typed: { bo: '5', gone: '7' }, weights: { ann: 1, gone: 2 } };
  const { transaction } = read({ transaction: { people: ['ann', 'bo', 'gone'], split } });
  assert.deepEqual(transaction.people, ['ann', 'bo']);
  assert.deepEqual(transaction.split, { how: 'amounts', typed: { bo: '5' }, weights: { ann: 1 } });
  const { parts, problem } = divide(transaction.split, transaction.people, 1550);
  assert.equal(problem, null);
  assert.equal(splitBy(1550, parts).reduce((sum, share) => sum + share.share_cents, 0), 1550);

  // None of them left: the form proposes whoever it always does.
  const alone = read({ transaction: { people: ['gone'], split }, invoice: { person: 'gone', notes: 'x' } });
  assert.deepEqual(alone, { transaction: {}, invoice: { notes: 'x' } });
});

test('a category renamed meanwhile is still the one that was chosen', () => {
  const renamed = { ...budget, categories: [{
    ...budget.categories[0], name: 'Groceries', subcategories: ['Market', 'Out'],
    parts: [{ id: 'p-shop', name: 'Market' }, { id: 'p-out', name: 'Out' }],
  }] };
  assert.deepEqual(read({ transaction: { filing, people: ['ann'] } }, renamed).transaction.filing,
    { ...filing, category: 'Groceries', subcategory: 'Market' });
});

test('one that has gone has to be chosen again', () => {
  const values = { transaction: { filing, people: ['ann'], subject: 'x' } };
  assert.deepEqual(read(values, { ...budget, categories: [] }).transaction, { people: ['ann'], subject: 'x' });
  const without = { ...budget, categories: [{ ...budget.categories[0], subcategories: ['Out'], parts: [{ id: 'p-out', name: 'Out' }] }] };
  assert.deepEqual(read(values, without).transaction.filing,
    { category: 'Food', category_id: 'c-food', subcategory: '', subcategory_id: '' });
  // None chosen yet.
  const empty = { category: '', subcategory: '' };
  assert.deepEqual(read({ transaction: { filing: empty, people: ['ann'] } }).transaction.filing, empty);
});

test('nothing new is recorded on an investment that was closed or deleted', () => {
  for (const asset of ['old', 'gone']) {
    assert.deepEqual(read({ operation: { asset, quantity: '2', fees: '' } }).operation, { quantity: '2', fees: '' });
  }
});
