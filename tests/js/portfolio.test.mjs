// What the investment records add up to.
//
// The figures here are the ones nobody can check by eye: an average cost after
// three buys at three prices, a realized gain on half a holding. Every case is
// worked out by hand in its comment, so a failure says which of the two is
// wrong — the code or the expectation.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildPositions, portfolioTotals, allocationByClass, valueSeries,
  assetClassSlot, ASSET_CLASSES, ONE_UNIT,
} = await import('../../webapp/js/portfolio.js');
const { parseQuantity, parseUnitPrice } = await import('../../webapp/js/units.js');

const TODAY = '2026-06-30';

function asset(over = {}) {
  return {
    id: 'a1', name: 'World ETF', symbol: 'VWCE', asset_class: 'etf',
    account: 'Broker', user_id: '', quantity_tracked: 1, icon: '', notes: '',
    sort_order: 0, closed: 0, updated_at: '2026-01-01T00:00:00Z', deleted: 0,
    ...over,
  };
}

let opCounter = 0;
function op(over = {}) {
  opCounter += 1;
  return {
    id: `i${opCounter}`, asset_id: 'a1', date: '2026-01-10', kind: 'buy',
    quantity_micro: 0, amount_cents: 0, fees_cents: 0, notes: '',
    linked_transaction_id: null, created_at: `2026-01-01T00:00:0${opCounter}Z`,
    updated_at: '2026-01-01T00:00:00Z', deleted: 0,
    ...over,
  };
}

function price(date, spelling, over = {}) {
  return {
    id: `a1:${date}`, asset_id: 'a1', date,
    unit_price_micro_cents: parseUnitPrice(spelling), source: 'manual',
    updated_at: `${date}T00:00:00Z`, deleted: 0, ...over,
  };
}

const only = (assets, txs, valuations, options = {}) =>
  buildPositions(assets, txs, valuations, { asOf: TODAY, ...options })[0];

// --- holdings -------------------------------------------------------------

test('an empty portfolio is empty, not broken', () => {
  assert.deepEqual(buildPositions([], [], [], { asOf: TODAY }), []);
  const totals = portfolioTotals([]);
  assert.equal(totals.valueCents, 0);
  assert.equal(totals.openCount, 0);
  assert.deepEqual(allocationByClass([]), []);
});

test('an asset with no operations holds nothing', () => {
  const p = only([asset()], [], []);
  assert.equal(p.quantityMicro, 0);
  assert.equal(p.costBasisCents, 0);
  assert.equal(p.valueCents, 0);
  assert.equal(p.priced, false);
  assert.equal(p.held, false);
});

test('an untouched single-unit asset is not an unpriced position', () => {
  // It holds one unit by definition, so "is anything here" cannot be read off
  // the quantity: a savings account created a minute ago must not report
  // itself as an open position nobody has valued.
  const account = asset({ asset_class: 'cash', quantity_tracked: 0 });
  const empty = only([account], [], []);
  assert.equal(empty.held, false);
  const totals = portfolioTotals([empty]);
  assert.equal(totals.openCount, 0);
  assert.equal(totals.unpricedCount, 0);

  // One payment in, and it is a position — still unvalued, and counted as such.
  const used = only([account], [op({ kind: 'buy', amount_cents: 100000 })], []);
  assert.equal(used.held, true);
  assert.equal(portfolioTotals([used]).unpricedCount, 1);

  // A price alone is enough too: somebody valued it, so it exists.
  const valued = only([account], [], [price('2026-06-01', '5000')]);
  assert.equal(valued.held, true);
  assert.equal(valued.priced, true);
});

test('buys add up and sells take away', () => {
  const p = only([asset()], [
    op({ kind: 'buy', quantity_micro: parseQuantity('10'), amount_cents: 100000 }),
    op({ kind: 'buy', quantity_micro: parseQuantity('5'), amount_cents: 60000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('3'), amount_cents: 40000 }),
  ], []);
  assert.equal(p.quantityMicro, parseQuantity('12'));
});

test('a sale can never take out more than is held', () => {
  // Two devices, one offline, can produce a sale bigger than the holding. It
  // must not leave a negative quantity that then values as negative money.
  const p = only([asset()], [
    op({ kind: 'buy', quantity_micro: parseQuantity('5'), amount_cents: 50000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('9'), amount_cents: 90000 }),
  ], []);
  assert.equal(p.quantityMicro, 0);
  assert.equal(p.costBasisCents, 0);
});

test('operations dated in the future are not held yet', () => {
  const p = only([asset()], [
    op({ date: '2026-01-10', quantity_micro: parseQuantity('10'), amount_cents: 100000 }),
    op({ date: '2026-12-01', quantity_micro: parseQuantity('10'), amount_cents: 100000 }),
  ], []);
  assert.equal(p.quantityMicro, parseQuantity('10'));
});

// --- average cost ---------------------------------------------------------

test('the cost of a holding is the average of what was paid for it', () => {
  // 10 units for 100.00 and 10 more for 140.00 -> 240.00 for 20 units.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ quantity_micro: parseQuantity('10'), amount_cents: 14000 }),
  ], []);
  assert.equal(p.costBasisCents, 24000);
  assert.equal(p.quantityMicro, parseQuantity('20'));
});

test('a commission paid on the way in is part of what the holding cost', () => {
  // 250.00 of units plus 1.00 of commission is one movement of 251.00 out.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('2.5'), amount_cents: 25100,
      fees_cents: 100 }),
  ], []);
  assert.equal(p.costBasisCents, 25100);
  assert.equal(p.tradeFeesCents, 100);
});

test('a partial sale takes its share of the cost and leaves the rest', () => {
  // 20 units cost 240.00, so 12.00 each. Selling 5 releases 60.00 of cost and
  // brings in 80.00: a realized gain of 20.00, with 180.00 of cost still held.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ quantity_micro: parseQuantity('10'), amount_cents: 14000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('5'), amount_cents: 8000 }),
  ], []);
  assert.equal(p.realizedCents, 2000);
  assert.equal(p.costBasisCents, 18000);
  assert.equal(p.quantityMicro, parseQuantity('15'));
});

test('a sale at a loss realizes a loss', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('10'), amount_cents: 7500 }),
  ], []);
  assert.equal(p.realizedCents, -2500);
  assert.equal(p.quantityMicro, 0);
  assert.equal(p.costBasisCents, 0);
});

test('selling everything leaves no cost behind, whatever the thirds', () => {
  // A holding that does not divide evenly: 3 buys, then out in three sales.
  // Selling the lot must leave the cost at exactly zero, not at a rounding
  // crumb that then shows as a permanent gain of one cent.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('1'), amount_cents: 3333 }),
    op({ quantity_micro: parseQuantity('1'), amount_cents: 3333 }),
    op({ quantity_micro: parseQuantity('1'), amount_cents: 3334 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('1'), amount_cents: 3400 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('1'), amount_cents: 3400 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('1'), amount_cents: 3400 }),
  ], []);
  assert.equal(p.quantityMicro, 0);
  assert.equal(p.costBasisCents, 0);
  // Paid 100.00, got back 102.00.
  assert.equal(p.realizedCents, 200);
});

test('same-day operations reduce in a determined order', () => {
  // Same date, so `date` alone cannot order them: created_at then id must, or
  // two devices reach two different average costs from the same rows.
  const rows = [
    op({ id: 'z', date: '2026-02-01', created_at: '2026-02-01T09:00:00Z',
      quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ id: 'a', date: '2026-02-01', created_at: '2026-02-01T08:00:00Z',
      quantity_micro: parseQuantity('10'), amount_cents: 20000 }),
    op({ id: 'm', date: '2026-02-01', created_at: '2026-02-01T10:00:00Z',
      kind: 'sell', quantity_micro: parseQuantity('10'), amount_cents: 15000 }),
  ];
  const forwards = only([asset()], rows, []);
  const backwards = only([asset()], rows.slice().reverse(), []);
  assert.deepEqual(
    [forwards.costBasisCents, forwards.realizedCents, forwards.quantityMicro],
    [backwards.costBasisCents, backwards.realizedCents, backwards.quantityMicro],
  );
  // 300.00 for 20 units is 15.00 each; selling 10 for 150.00 breaks even.
  assert.equal(forwards.realizedCents, 0);
  assert.equal(forwards.costBasisCents, 15000);
});

// --- income and charges ---------------------------------------------------

test('a dividend is income and changes neither holding nor cost', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'dividend', amount_cents: 450 }),
  ], []);
  assert.equal(p.incomeCents, 450);
  assert.equal(p.costBasisCents, 10000);
  assert.equal(p.quantityMicro, parseQuantity('10'));
});

test('a standing charge is kept apart from a trade commission', () => {
  // A custody fee buys no units: adding it to the cost would raise the price
  // of units it never bought, and quietly hide itself as an unrealized loss.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000,
      fees_cents: 95 }),
    op({ kind: 'fee', amount_cents: 300 }),
  ], []);
  assert.equal(p.costBasisCents, 10000);
  assert.equal(p.chargesCents, 300);
  assert.equal(p.tradeFeesCents, 95);
});

test('total return is the gain, the sales, the income, less the charges', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('5'), amount_cents: 6000 }),
    op({ kind: 'dividend', amount_cents: 450 }),
    op({ kind: 'fee', amount_cents: 300 }),
  ], [price('2026-06-01', '12')]);
  // 5 units left, cost 50.00, worth 60.00 -> 10.00 unrealized.
  assert.equal(p.unrealizedCents, 1000);
  // Sold 5 for 60.00 that had cost 50.00 -> 10.00 realized.
  assert.equal(p.realizedCents, 1000);
  assert.equal(p.totalReturnCents, 1000 + 1000 + 450 - 300);
});

// --- valuation ------------------------------------------------------------

test('the value is the latest price on or before the date asked for', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
  ], [
    price('2026-03-01', '11'),
    price('2026-06-01', '12'),
    price('2026-12-01', '99'),  // after asOf: must not be used
  ]);
  assert.equal(p.priceDate, '2026-06-01');
  assert.equal(p.valueCents, 12000);
  assert.equal(p.unrealizedCents, 2000);
});

test('an unvalued holding is carried at what it cost, and says so', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
  ], []);
  assert.equal(p.priced, false);
  assert.equal(p.valueCents, 10000);   // not zero: that would be a bigger lie
  assert.equal(p.unrealizedCents, 0);
  assert.equal(portfolioTotals([p]).unpricedCount, 1);
});

test('a price older than the window is used, and flagged as old', () => {
  const fresh = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
  ], [price('2026-06-28', '12')]);
  assert.equal(fresh.stale, false);

  const old = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
  ], [price('2026-04-01', '12')]);
  assert.equal(old.stale, true);
  assert.equal(old.valueCents, 12000);   // still counted
  assert.equal(portfolioTotals([old]).staleCount, 1);
});

test('a closed-out position is not counted as open or unpriced', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('10'), amount_cents: 11000 }),
  ], []);
  const totals = portfolioTotals([p]);
  assert.equal(totals.openCount, 0);
  assert.equal(totals.unpricedCount, 0);
  assert.equal(totals.realizedCents, 1000);
});

// --- single-unit assets ---------------------------------------------------

test('a deposit account holds one unit and costs what was paid in', () => {
  const account = asset({ id: 'a1', asset_class: 'cash', quantity_tracked: 0 });
  const p = only([account], [
    op({ kind: 'buy', amount_cents: 500000 }),   // paid in 5000.00
    op({ kind: 'buy', amount_cents: 100000 }),   // and 1000.00 more
    op({ kind: 'sell', amount_cents: 50000 }),   // took back 500.00
  ], [price('2026-06-01', '5562')]);
  assert.equal(p.tracked, false);
  assert.equal(p.quantityMicro, ONE_UNIT);
  assert.equal(p.costBasisCents, 550000);   // 5500.00 net paid in
  assert.equal(p.netContributedCents, 550000);
  // One unit, so the unit price is the whole value.
  assert.equal(p.valueCents, 556200);
  assert.equal(p.unrealizedCents, 6200);
  assert.equal(p.realizedCents, 0);   // a withdrawal is not a gain
});

test('interest credited to an account is not counted twice', () => {
  // The interest raises the balance, so the next valuation already contains it.
  // Counting it as income *and* as the gap between cost and value would report
  // twice the return the account actually made.
  const account = asset({ asset_class: 'cash', quantity_tracked: 0 });
  const p = only([account], [
    op({ kind: 'buy', amount_cents: 600000 }),      // paid in 6000.00
    op({ kind: 'dividend', amount_cents: 7522 }),   // 75.22 of interest, kept
  ], [price('2026-06-01', '6075.22')]);             // so the balance is 6075.22

  assert.equal(p.incomeCents, 7522);
  assert.equal(p.valueCents, 607522);
  // Retained interest is part of the account's book value...
  assert.equal(p.costBasisCents, 607522);
  assert.equal(p.unrealizedCents, 0);
  // ...but not of what the household paid in, which is what the chart draws.
  assert.equal(p.netContributedCents, 600000);
  // The return is the interest, once.
  assert.equal(p.totalReturnCents, 7522);
});

test("a share's dividend is cash that left the position", () => {
  // The opposite case: the money is paid out, so the holding is worth no more
  // than it was and the dividend is return on its own.
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'dividend', amount_cents: 450 }),
  ], [price('2026-06-01', '11')]);
  assert.equal(p.costBasisCents, 10000);   // unchanged by the dividend
  assert.equal(p.valueCents, 11000);
  assert.equal(p.unrealizedCents, 1000);
  assert.equal(p.incomeCents, 450);
  assert.equal(p.totalReturnCents, 1450);
});

test('an account that has returned more than it was given goes below zero', () => {
  const account = asset({ asset_class: 'cash', quantity_tracked: 0 });
  const p = only([account], [
    op({ kind: 'buy', amount_cents: 100000 }),
    op({ kind: 'sell', amount_cents: 120000 }),
  ], []);
  assert.equal(p.costBasisCents, -20000);
  assert.equal(p.netContributedCents, -20000);
});

// --- filtering by person --------------------------------------------------

test('a person sees their own assets, not the household ones', () => {
  const assets = [
    asset({ id: 'h', user_id: '', name: 'Household ETF' }),
    asset({ id: 'u1', user_id: 'anna', name: "Anna's fund" }),
    asset({ id: 'u2', user_id: 'bruno', name: "Bruno's fund" }),
  ];
  const all = buildPositions(assets, [], [], { asOf: TODAY });
  assert.deepEqual(all.map((p) => p.asset.id), ['h', 'u1', 'u2']);

  const anna = buildPositions(assets, [], [], { asOf: TODAY, userId: 'anna' });
  assert.deepEqual(anna.map((p) => p.asset.id), ['u1']);
});

test('a closed asset still comes back, with what it realized', () => {
  // What belongs in a list and what belongs in a total is the view's question;
  // dropping it here would lose the gain it made while it was open.
  const p = only([asset({ closed: 1 })], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('10'), amount_cents: 13000 }),
  ], []);
  assert.equal(p.asset.closed, 1);
  assert.equal(p.realizedCents, 3000);
});

// --- allocation -----------------------------------------------------------

test('allocation groups by class, largest first, and shares sum to one', () => {
  const assets = [
    asset({ id: 'a1', asset_class: 'etf' }),
    asset({ id: 'a2', asset_class: 'etf' }),
    asset({ id: 'a3', asset_class: 'crypto' }),
  ];
  const txs = [
    op({ asset_id: 'a1', quantity_micro: parseQuantity('1'), amount_cents: 10000 }),
    op({ asset_id: 'a2', quantity_micro: parseQuantity('1'), amount_cents: 20000 }),
    op({ asset_id: 'a3', quantity_micro: parseQuantity('1'), amount_cents: 10000 }),
  ];
  const slices = allocationByClass(
    buildPositions(assets, txs, [], { asOf: TODAY }),
  );
  assert.deepEqual(slices.map((s) => s.assetClass), ['etf', 'crypto']);
  assert.equal(slices[0].valueCents, 30000);
  assert.equal(slices[0].count, 2);
  assert.equal(slices.reduce((s, c) => s + c.share, 0), 1);
});

test('a position worth nothing gets no slice of the ring', () => {
  const p = only([asset()], [
    op({ quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
    op({ kind: 'sell', quantity_micro: parseQuantity('10'), amount_cents: 10000 }),
  ], []);
  assert.equal(p.valueCents, 0);
  assert.deepEqual(allocationByClass([p]), []);
});

// --- the series over time -------------------------------------------------

test('the value series follows the money in, bucket by bucket', () => {
  const txs = [
    op({ date: '2026-01-15', quantity_micro: parseQuantity('10'),
      amount_cents: 10000 }),
    op({ date: '2026-03-15', quantity_micro: parseQuantity('10'),
      amount_cents: 12000 }),
  ];
  const prices = [price('2026-01-31', '10'), price('2026-02-28', '11'),
    price('2026-03-31', '13')];
  const series = valueSeries([asset()], txs, prices,
    ['2026-01', '2026-02', '2026-03'], 'month', { asOf: TODAY });

  assert.deepEqual(series.map((b) => b.key), ['2026-01', '2026-02', '2026-03']);
  // End of January: 10 units at 10.00.
  assert.equal(series[0].valueCents, 10000);
  assert.equal(series[0].netContributedCents, 10000);
  // End of February: still 10 units, now at 11.00. No new money.
  assert.equal(series[1].valueCents, 11000);
  assert.equal(series[1].netContributedCents, 10000);
  // End of March: 20 units at 13.00, 220.00 paid in altogether.
  assert.equal(series[2].valueCents, 26000);
  assert.equal(series[2].netContributedCents, 22000);
});

test('a bucket that has not finished is marked and valued as of today', () => {
  const series = valueSeries([asset()], [
    op({ date: '2026-01-15', quantity_micro: parseQuantity('10'),
      amount_cents: 10000 }),
  ], [price('2026-01-31', '10')], ['2026-01', '2026-06'], 'month',
  { asOf: TODAY });
  assert.equal(series[0].incomplete, false);
  assert.equal(series[0].asOf, '2026-01-31');
  // June is the month TODAY falls in: its close has not arrived.
  assert.equal(series[1].incomplete, true);
  assert.equal(series[1].asOf, TODAY);
});

// --- colour ---------------------------------------------------------------

test('a class keeps its palette slot whatever the chart order', () => {
  // The allocation ring is sorted largest-first, so ranks move as the portfolio
  // moves. Colour has to follow the class, or a slice appears to change into
  // something else because another one grew.
  const slots = ASSET_CLASSES.map(assetClassSlot);
  assert.deepEqual(slots, [...ASSET_CLASSES.keys()]);
  assert.equal(new Set(slots).size, ASSET_CLASSES.length); // no two share one
  // A class this version does not know falls in with "other" rather than
  // throwing or landing on somebody else's colour.
  assert.equal(assetClassSlot('shares-of-something-new'),
    assetClassSlot('other'));
  assert.equal(assetClassSlot(undefined), assetClassSlot('other'));
});
