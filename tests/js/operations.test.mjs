// Operations on an asset, and the prices found for it, before they are saved.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { impliedUnitPrice, isTracked, kindMovesUnits, oversellCausedBy } = await import(
  '../../app/src/core/operations.js');
const { parseQuantity, parseUnitPrice } = await import('../../app/src/core/units.js');
const { offerOf } = await import('../../app/src/core/quotes.js');

const fund = { id: 'fund', quantity_tracked: 1 };
const other = { id: 'other', quantity_tracked: 1 };
const account = { id: 'account', quantity_tracked: 0 };
const assets = [fund, other, account];
const op = (id, kind, date, quantity, over = {}) => ({
  id, kind, date, asset_id: 'fund', quantity_micro: parseQuantity(quantity),
  amount_cents: 1000, fees_cents: 0, created_at: `${date}T10:00:00Z`, deleted: 0, ...over,
});

test('the price of a unit is what is left of the cash after the commission', () => {
  // 1005.00 paid, 5.00 of it commission, for 10 units: 100.00 each.
  const buy = { kind: 'buy', amountCents: 100500, feesCents: 500, quantityMicro: parseQuantity('10') };
  assert.equal(impliedUnitPrice(buy), parseUnitPrice('100'));
  // 995.00 received after a commission of 5.00: the market paid 100.00 as well.
  assert.equal(impliedUnitPrice({ ...buy, kind: 'sell', amountCents: 99500 }), parseUnitPrice('100'));
});

test('there is no unit price until there is something to divide', () => {
  const half = { kind: 'buy', amountCents: 100500, feesCents: 0, quantityMicro: 0 };
  assert.equal(impliedUnitPrice(half), null);
  assert.equal(impliedUnitPrice({ ...half, amountCents: null, quantityMicro: 1 }), null);
  assert.equal(impliedUnitPrice({ ...half, kind: 'dividend', quantityMicro: 1 }), null);
  assert.ok(!kindMovesUnits('fee'));
});

test('an asset from before there was a choice is counted in units', () => {
  assert.ok(isTracked({ id: 'x' }));
  assert.ok(!isTracked(account));
  assert.ok(!isTracked(undefined));
});

test('selling more than is held is caught, and up to it is not', () => {
  const bought = op('b', 'buy', '2026-01-10', '5');
  const sale = (quantity) => op('s', 'sell', '2026-02-10', quantity);
  assert.equal(oversellCausedBy(sale('5'), undefined, [bought], assets), null);
  assert.equal(oversellCausedBy(sale('6'), undefined, [bought], assets).op.id, 's');
});

test('a purchase cannot be made smaller than what was sold of it', () => {
  const bought = op('b', 'buy', '2026-01-10', '5');
  const sold = op('s', 'sell', '2026-02-10', '4');
  const rows = [bought, sold];
  assert.equal(oversellCausedBy({ ...bought, quantity_micro: parseQuantity('4') }, bought, rows, assets), null);
  const less = oversellCausedBy({ ...bought, quantity_micro: parseQuantity('3') }, bought, rows, assets);
  assert.equal(less.op.id, 's');
  // Moved to a day after the sale, it was not there to sell from.
  assert.equal(oversellCausedBy({ ...bought, date: '2026-03-01' }, bought, rows, assets).op.id, 's');
});

test('an operation moved to another asset must not leave the first one short', () => {
  const bought = op('b', 'buy', '2026-01-10', '5');
  const rows = [bought, op('s', 'sell', '2026-02-10', '4')];
  assert.equal(oversellCausedBy({ ...bought, asset_id: 'other' }, bought, rows, assets).op.id, 's');
});

test('records already short are not held against another correction', () => {
  // Saved by an earlier version, which did not check.
  const rows = [op('b', 'buy', '2026-01-10', '5'), op('s', 'sell', '2026-02-10', '9')];
  const dividend = op('d', 'dividend', '2026-03-01', '0');
  assert.equal(oversellCausedBy({ ...dividend, amount_cents: 1 }, dividend, [...rows, dividend], assets), null);
  // Selling still more is a mistake of its own, and so is keeping this one.
  assert.equal(oversellCausedBy(op('n', 'sell', '2026-03-01', '1'), undefined, rows, assets).op.id, 'n');
  assert.equal(oversellCausedBy({ ...rows[1], fees_cents: 1 }, rows[1], rows, assets).op.id, 's');
});

test('an account has no units to run out of', () => {
  const out = op('w', 'sell', '2026-02-10', '1', { asset_id: 'account', quantity_micro: 0 });
  assert.equal(oversellCausedBy(out, undefined, [], assets), null);
});

test('a price in another currency is never offered as if it were ours', () => {
  assert.equal(offerOf({ currency: 'EUR' }, 'EUR'), 'sure');
  assert.equal(offerOf({ currency: 'USD' }, 'EUR'), 'foreign');
  assert.equal(offerOf({ currency: '' }, 'EUR'), 'unsure');
  assert.equal(offerOf(undefined, 'EUR'), 'none');
});
