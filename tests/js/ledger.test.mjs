// What the ledger shows, and what it adds up to.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { passes, sorted, totalsOf, byDay } = await import('../../app/src/core/ledger.js');

const paid = (over = {}) => ({
  id: 't1', date: '2026-03-10', direction: 'expense', amount_cents: 4250,
  subject: 'Caffè Roma', description: 'breakfast', category: 'Food',
  subcategory: 'Out', shares: [{ user_id: 'u1' }, { user_id: 'u2' }],
  created_at: '2026-03-10T08:00:00Z', ...over,
});
const invoice = (over = {}) => ({
  id: 'v1', issue_date: '2026-03-01', payment_date: null, year: 2026, number: 7,
  invoice_type: 'electronic', amount_cents: 100000, subject: 'Acme',
  notes: 'website', user_id: 'u1', created_at: '2026-03-01T08:00:00Z', ...over,
});
const contract = (over = {}) => ({
  id: 'c1', payment_date: '2026-02-01', amount_cents: 50000, contractor: 'Beta',
  notes: 'lessons', user_id: 'u2', created_at: '2026-02-01T08:00:00Z', ...over,
});

const shown = (type, row, filters) => passes(type, row, filters);

test('with nothing to look for, everything is shown', () => {
  assert.ok(shown('transaction', paid(), {}));
  // A field that was opened and left empty is not a filter.
  assert.ok(shown('transaction', paid(), { query: '', from: '', min: '', person: '' }));
});

test('a search finds a word wherever it was typed, accents or not', () => {
  for (const query of ['caffe', 'BREAKFAST', 'food', 'out', '  roma ']) {
    assert.ok(shown('transaction', paid(), { query }), query);
  }
  assert.ok(!shown('transaction', paid(), { query: 'dinner' }));
  // Two fields next to each other do not make a word between them.
  assert.ok(!shown('transaction', paid(), { query: 'romabreakfast' }));
  assert.ok(shown('invoice', invoice(), { query: '7/2026' }));
  assert.ok(shown('invoice', invoice(), { query: 'website' }));
  assert.ok(shown('contract', contract(), { query: 'beta' }));
});

test('both ends of a period are part of it', () => {
  const day = { from: '2026-03-10', to: '2026-03-10' };
  assert.ok(shown('transaction', paid(), day));
  assert.ok(!shown('transaction', paid({ date: '2026-03-09' }), day));
  assert.ok(!shown('transaction', paid({ date: '2026-03-11' }), day));
  // An invoice belongs to the day it was issued.
  assert.ok(shown('invoice', invoice({ payment_date: '2026-05-01' }), { to: '2026-03-31' }));
});

test('a shared entry is found under each of the people it is shared between', () => {
  assert.ok(shown('transaction', paid(), { person: 'u2' }));
  assert.ok(!shown('transaction', paid(), { person: 'u3' }));
  assert.ok(shown('contract', contract(), { person: 'u2' }));
  assert.ok(!shown('contract', contract(), { person: 'u1' }));
});

test('every filter has to pass, not just one', () => {
  const both = { direction: 'expense', category: 'Food' };
  assert.ok(shown('transaction', paid(), both));
  assert.ok(!shown('transaction', paid({ category: 'Home' }), both));
  assert.ok(!shown('transaction', paid({ direction: 'income' }), both));
});

const refund = (over = {}) => paid({ id: 'r1', amount_cents: -3000, ...over });

test('refunds are found among the expenses, and by themselves', () => {
  // Statistics takes them off the expenses: the same filter has to give the
  // same figure here.
  assert.ok(shown('transaction', refund(), { direction: 'expense' }));
  assert.ok(shown('transaction', refund(), { direction: 'refund' }));
  assert.ok(!shown('transaction', refund(), { direction: 'income' }));
  assert.ok(!shown('transaction', paid(), { direction: 'refund' }));
  assert.ok(!shown('transaction', paid({ direction: 'income' }), { direction: 'refund' }));
});

test('a refund of 30.00 is an amount of 30.00', () => {
  assert.ok(shown('transaction', refund(), { min: '30', max: '30' }));
  assert.ok(!shown('transaction', refund(), { max: '29.99' }));
  assert.ok(!shown('transaction', refund(), { min: '30.01' }));
  const rows = [refund({ id: 'r' }), paid({ id: 'a', amount_cents: 1000 }),
    paid({ id: 'b', amount_cents: 5000 })];
  const order = (sort) => sorted('transaction', rows, sort).map((row) => row.id).join('');
  assert.equal(order('amount-desc'), 'bra');
  assert.equal(order('amount-asc'), 'arb');
});

test('an amount is read as it is everywhere else, and both limits count', () => {
  assert.ok(shown('transaction', paid(), { min: '42,50', max: '42.50' }));
  assert.ok(!shown('transaction', paid(), { min: '42.51' }));
  assert.ok(!shown('transaction', paid(), { max: '42.49' }));
  // Halfway through typing: hiding everything would look like losing it.
  assert.ok(shown('transaction', paid(), { min: '12+' }));
});

test('an invoice is looked up by year, number and whether it was paid', () => {
  assert.ok(shown('invoice', invoice(), { year: '2026', number: '7' }));
  assert.ok(!shown('invoice', invoice(), { number: '8' }));
  assert.ok(shown('invoice', invoice(), { paid: 'unpaid' }));
  assert.ok(!shown('invoice', invoice(), { paid: 'paid' }));
  assert.ok(shown('invoice', invoice({ payment_date: '2026-04-01' }), { paid: 'paid' }));
});

test('one day keeps the order things were entered in', () => {
  const rows = [
    paid({ id: 'a', created_at: '2026-03-10T09:00:00Z', amount_cents: 100 }),
    paid({ id: 'b', created_at: '2026-03-10T10:00:00Z', amount_cents: 300 }),
    paid({ id: 'c', date: '2026-03-11', amount_cents: 200 }),
  ];
  const order = (sort) => sorted('transaction', rows, sort).map((row) => row.id).join('');
  assert.equal(order('date-desc'), 'cba');
  assert.equal(order('date-asc'), 'abc');
  assert.equal(order('amount-desc'), 'bca');
  assert.equal(order('amount-asc'), 'acb');
  // The rows themselves belong to the replica and stay as they were.
  assert.equal(rows.map((row) => row.id).join(''), 'abc');
});

test('the totals are those of the rows given, in whole cents', () => {
  assert.deepEqual(totalsOf('transaction', [
    paid(), paid({ amount_cents: 10 }), paid({ direction: 'income', amount_cents: 5000 }),
  ]), { count: 3, income: 5000, expense: 4260, balance: 740, unpaid: 0 });
  assert.deepEqual(totalsOf('transaction', []),
    { count: 0, income: 0, expense: 0, balance: 0, unpaid: 0 });
});

test('a refund comes off the expenses and is no income', () => {
  // 42.50 spent and 30.00 given back: 12.50 spent.
  assert.deepEqual(totalsOf('transaction', [paid(), refund()]),
    { count: 2, income: 0, expense: 1250, balance: -1250, unpaid: 0 });
  // On a day with nothing else, more came back than went out.
  assert.equal(totalsOf('transaction', [refund()]).balance, 3000);
});

test('an invoice nobody has paid yet counts, and is told apart', () => {
  const totals = totalsOf('invoice', [
    invoice(), invoice({ payment_date: '2026-04-01', amount_cents: 20000 }),
  ]);
  assert.equal(totals.income, 120000);
  assert.equal(totals.unpaid, 100000);
});

test('rows are gathered by day, in the order they come', () => {
  const rows = [
    paid({ id: 'a', date: '2026-03-11' }), paid({ id: 'b' }), paid({ id: 'c' }),
  ];
  assert.deepEqual(byDay('transaction', rows).map(({ day, rows: list }) => (
    [day, list.map((row) => row.id).join('')])),
  [['2026-03-11', 'a'], ['2026-03-10', 'bc']]);
  assert.deepEqual(byDay('transaction', []), []);
});
