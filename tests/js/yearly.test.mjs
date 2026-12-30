// What an investment earned per year.
//
// The cases are laid out so that the answer can be worked out by hand, in the
// comment: 2022, 2023 and 2025 have 365 days, and between the first of January
// of one and of the next there is exactly one year.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildPositions, ONE_UNIT } = await import('../../app/src/core/portfolio.js');
const { yearlyReturn } = await import('../../app/src/core/yearly.js');
const { parseQuantity, parseUnitPrice } = await import('../../app/src/core/units.js');
const { addDays } = await import('../../app/src/core/util.js');

const TODAY = '2026-06-30';
const START = '2022-01-01';
const YEAR_1 = '2023-01-01';
const YEAR_2 = '2024-01-01';

const asset = (over = {}) => ({
  id: 'a1', name: 'World ETF', symbol: '', asset_class: 'etf', account: '',
  user_id: '', quantity_tracked: 1, icon: '', notes: '', sort_order: 0, closed: 0,
  updated_at: '2022-01-01T00:00:00Z', deleted: 0, ...over,
});
const account = (over = {}) => asset({ asset_class: 'cash', quantity_tracked: 0, ...over });

let made = 0;
const op = (kind, date, cents, over = {}) => {
  made += 1;
  return {
    id: `i${String(made).padStart(5, '0')}`, asset_id: 'a1', date, kind,
    quantity_micro: 0, amount_cents: cents, fees_cents: 0, notes: '',
    linked_transaction_id: null, created_at: '', updated_at: '', deleted: 0, ...over,
  };
};
const units = (spelling) => ({ quantity_micro: parseQuantity(spelling) });

const price = (date, spelling, asset_id = 'a1') => ({
  id: `${asset_id}:${date}`, asset_id, date,
  unit_price_micro_cents: spelling === '0' ? 0 : parseUnitPrice(spelling),
  source: 'manual', updated_at: `${date}T00:00:00Z`, deleted: 0,
});

const of = (assets, ops, prices, options = {}) => yearlyReturn(
  buildPositions(assets, ops, prices, { asOf: TODAY, ...options }), prices,
  options.asOf || TODAY,
);

const isRate = ({ rate, missing }, expected) => {
  assert.equal(missing, null);
  assert.ok(rate !== null, 'there is a rate');
  assert.ok(Math.abs(rate - expected) < 1e-6, `${rate} is not ${expected}`);
};
const TOO_SOON = { rate: null, missing: 'time' };
const NEEDS_PRICE = { rate: null, missing: 'price' };
const NOTHING = { rate: null, missing: null };

// --- one payment ------------------------------------------------------------

test('a tenth more after one year is 10% a year', () => {
  isRate(of([asset()], [op('buy', START, 100000, units('10'))],
    [price(YEAR_1, '110')]), 0.10);
});

test('the same gain over two years is less per year', () => {
  // 1000.00 at 10% is 1100.00, and at 10% again 1210.00.
  isRate(of([asset()], [op('buy', START, 100000, units('10'))],
    [price(YEAR_2, '121')]), 0.10);
  // 1100.00 after two years: the square root of 1.1.
  isRate(of([asset()], [op('buy', START, 100000, units('10'))],
    [price(YEAR_2, '110')]), Math.sqrt(1.1) - 1);
});

test('a loss is a yearly loss', () => {
  // 1000.00, 900.00, 810.00.
  isRate(of([asset()], [op('buy', START, 100000, units('10'))],
    [price(YEAR_2, '81')]), -0.10);
});

test('money that earned nothing earned nothing a year', () => {
  assert.deepEqual(of([account()], [op('buy', START, 100000)],
    [price(YEAR_2, '1000')]), { rate: 0, missing: null });
});

test('a holding that came to nothing lost all of it', () => {
  const ops = [op('buy', START, 100000, units('10'))];
  assert.deepEqual(of([asset()], ops, [price(YEAR_2, '0')]),
    { rate: -1, missing: null });
  // An account at zero is not held any more, and is still a loss.
  assert.deepEqual(of([account()], [op('buy', START, 100000)], [price(YEAR_2, '0')]),
    { rate: -1, missing: null });
});

// --- several payments ---------------------------------------------------------

test('a later payment only counts for the time it was in', () => {
  // 1000.00 for two years at 10% is 1210.00, and 1000.00 for one is 1100.00.
  isRate(of([account()],
    [op('buy', START, 100000), op('buy', YEAR_1, 100000)],
    [price(YEAR_2, '2310')]), 0.10);
});

test('money taken out stops counting when it leaves', () => {
  // 1000.00 becomes 1100.00, of which 600.00 leaves; 500.00 becomes 550.00.
  isRate(of([account()],
    [op('buy', START, 100000), op('sell', YEAR_1, 60000)],
    [price(YEAR_2, '550')]), 0.10);
});

test('a savings account gives back the rate it pays', () => {
  // The definition itself: an account that really pays a known rate, day after
  // day, with payments in and out whenever they happen.
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let run = 0; run < 60; run += 1) {
    const rate = -0.4 + random() * 1.2;
    let balance = 5000000;
    let day = 0;
    const ops = [op('buy', START, balance)];
    for (let n = 0; n < 25; n += 1) {
      const days = 1 + Math.floor(random() * 60);
      day += days;
      balance *= (1 + rate) ** (days / 365);
      const cents = Math.floor(random() * 300000);
      const out = random() < 0.4 && cents < balance;
      balance += out ? -cents : cents;
      ops.push(op(out ? 'sell' : 'buy', addDays(START, day), cents));
    }
    const last = addDays(START, day + 30);
    balance *= (1 + rate) ** (30 / 365);
    const found = of([account()], ops,
      [price(last, (balance / 100).toFixed(2))], { asOf: last });
    assert.ok(found.rate !== null && Math.abs(found.rate - rate) < 1e-5,
      `run ${run}: ${found.rate} is not ${rate}`);
  }
});

// --- what counts as money back -------------------------------------------------

test('a dividend is money back, on the day it was paid', () => {
  // 1000.00 that pays 100.00 a year and is still worth 1000.00.
  isRate(of([asset()], [
    op('buy', START, 100000, units('10')),
    op('dividend', YEAR_1, 10000), op('dividend', YEAR_2, 10000),
  ], [price(YEAR_2, '100')]), 0.10);
});

test('interest stays in the account and is not counted twice', () => {
  isRate(of([account()],
    [op('buy', START, 100000), op('dividend', '2022-12-31', 10000)],
    [price(YEAR_1, '1100')]), 0.10);
});

test('rent is money back, and a house valued at the start began there', () => {
  isRate(of([account({ asset_class: 'property' })],
    [op('dividend', YEAR_1, 500000)],
    [price(START, '100000'), price(YEAR_1, '100000')]), 0.05);
});

test('a charge is money paid, unless it came out of the balance', () => {
  // 1200.00 less a charge of 100.00 at the end of the year.
  isRate(of([asset()],
    [op('buy', START, 100000, units('10')), op('fee', YEAR_1, 10000)],
    [price(YEAR_1, '120')]), 0.10);
  // The bank took its 100.00 itself: the 1100.00 already say so.
  isRate(of([account()],
    [op('buy', START, 100000), op('fee', '2022-12-31', 10000)],
    [price(YEAR_1, '1100')]), 0.10);
});

test('commissions are part of what was paid', () => {
  // 990.00 of units and 10.00 of commission: 1000.00 left the household.
  isRate(of([asset()],
    [op('buy', START, 100000, { ...units('9.9'), fees_cents: 1000 })],
    [price(YEAR_1, '110')]), 0.089);
});

// --- not long enough ----------------------------------------------------------

test('there is no yearly figure before a year has passed', () => {
  const ops = [op('buy', START, 100000, units('10'))];
  const on = (date, spelling) => of([asset()], ops, [price(date, spelling)], { asOf: date });
  assert.deepEqual(on('2022-01-22', '103'), TOO_SOON);
  assert.deepEqual(on('2022-12-31', '110'), TOO_SOON);
  isRate(on(YEAR_1, '110'), 0.10);
  // On the day it was bought, whatever its price.
  for (const spelling of ['99', '100', '101']) assert.deepEqual(on(START, spelling), TOO_SOON);
});

test('a small old payment does not vouch for a large recent one', () => {
  // 100.00 two years ago and 20 000.00 three weeks ago, up 3%: 67% a year.
  assert.deepEqual(of([account()],
    [op('buy', START, 10000), op('buy', '2023-12-11', 2000000)],
    [price(YEAR_2, '20703')], { asOf: YEAR_2 }), TOO_SOON);
});

test('a year of equal monthly payments is long enough', () => {
  const ops = Array.from({ length: 12 }, (_, n) =>
    op('buy', `2022-${String(n + 1).padStart(2, '0')}-01`, 10000));
  const { rate } = of([account()], ops, [price(YEAR_1, '1260')]);
  // 60.00 on an average of about 645.00 through the year.
  assert.ok(rate > 0.08 && rate < 0.11, `${rate}`);
});

test('what was sold briefly after it was bought never gets one', () => {
  assert.deepEqual(of([asset({ closed: 1 })], [
    op('buy', START, 100000, units('10')),
    op('sell', '2022-03-01', 110000, units('10')),
  ], []), TOO_SOON);
});

test('time with nothing in does not count as time', () => {
  // Four months in 2022, and six more after seven with nothing in: ten in all,
  // over a year and five months.
  assert.deepEqual(of([account()], [
    op('buy', START, 100000), op('sell', '2022-05-01', 101000),
    op('buy', '2022-12-01', 100000), op('sell', '2023-06-01', 101000),
  ], [price('2023-06-01', '0')]), TOO_SOON);
});

test('taking out more than was paid in does not end the investment', () => {
  // Half of it is sold for more than all of it cost, and the rest is kept for
  // years. Measured by what was paid in, nothing would be in since the sale.
  const { rate, missing } = of([asset()], [
    op('buy', START, 100000, units('10')),
    op('sell', '2022-07-01', 110000, units('5')),
  ], [price('2026-01-01', '400')]);
  assert.equal(missing, null);
  // 1000.00 in for 1461 days, 1100.00 out for the last 1280 of them, and the
  // 2000.00 that five units are worth.
  const worth = 1000 * (1 + rate) ** (1461 / 365) - 1100 * (1 + rate) ** (1280 / 365);
  assert.ok(Math.abs(worth - 2000) < 0.01, `${rate} leads to ${worth}`);
});

test('an account used every month is as old as its balance', () => {
  // 5000.00 that stay, and 3000.00 that come and go within the month.
  const ops = [op('buy', START, 500000)];
  for (let month = 1; month <= 12; month += 1) {
    const on = `2022-${String(month).padStart(2, '0')}`;
    ops.push(op('buy', `${on}-05`, 300000), op('sell', `${on}-25`, 300000));
  }
  const { rate } = of([account()], ops, [price(YEAR_1, '5100')]);
  assert.ok(rate > 0.01 && rate < 0.02, `${rate}`);
});

// --- up to the last price -------------------------------------------------------

test('an old price is a result up to its day, not up to today', () => {
  // 10% in the first year, and nobody has looked since.
  const ops = [op('buy', START, 100000, units('10'))];
  isRate(of([asset()], ops, [price(YEAR_1, '110')], { asOf: '2023-01-01' }), 0.10);
  isRate(of([asset()], ops, [price(YEAR_1, '110')], { asOf: TODAY }), 0.10);
});

test('what was paid in after the last price has no result yet', () => {
  const ops = [op('buy', START, 100000)];
  const prices = [price(YEAR_1, '1100')];
  isRate(of([account()], [...ops, op('buy', '2026-06-01', 900000)], prices), 0.10);
  isRate(of([asset()], [op('buy', START, 100000, units('10')),
    op('buy', '2026-06-01', 900000, units('50'))], [price(YEAR_1, '110')]), 0.10);
});

test('interest recorded after the last price is a result too', () => {
  // Valued at the start, and from then on only its interest is recorded.
  isRate(of([account()],
    [op('buy', START, 100000), op('dividend', YEAR_1, 10000)],
    [price(START, '1000')]), 0.10);
  // The same, never valued at all.
  isRate(of([account()],
    [op('buy', START, 100000), op('dividend', YEAR_1, 10000),
      op('buy', '2026-06-01', 500000)], []), 0.10);
});

test('the rent of a house after its last value waits for the next', () => {
  // The house itself may have gained or lost since.
  const house = account({ asset_class: 'property' });
  isRate(of([house], [op('dividend', YEAR_1, 500000), op('dividend', '2025-01-01', 500000)],
    [price(START, '100000'), price(YEAR_1, '100000')]), 0.05);
});

test('a holding that was never priced has no yearly figure', () => {
  const ops = [op('buy', START, 100000, units('10'))];
  assert.deepEqual(of([asset()], ops, []), NEEDS_PRICE);
  assert.deepEqual(of([account()], [op('buy', START, 100000)], []), NEEDS_PRICE);
  // Not even with a dividend: what the shares are worth is still unknown.
  assert.deepEqual(of([asset()], [...ops, op('dividend', YEAR_1, 1000)], []), NEEDS_PRICE);
  // In its first year a price would not bring one either.
  assert.deepEqual(of([asset()], ops, [], { asOf: '2022-12-31' }), TOO_SOON);
  assert.deepEqual(of([asset()], ops, [], { asOf: YEAR_1 }), NEEDS_PRICE);
});

test('years with one early price want a recent one, not more time', () => {
  const ops = [op('buy', START, 100000, units('10'))];
  assert.deepEqual(of([asset()], ops, [price(START, '100')]), NEEDS_PRICE);
  assert.deepEqual(of([asset()], ops, [price('2022-12-31', '110')]), NEEDS_PRICE);
  // Not yet a week old, a price is recent: it is the time that is missing.
  assert.deepEqual(of([asset()], ops, [price('2022-12-31', '110')], { asOf: YEAR_1 }), TOO_SOON);
});

// --- closed ----------------------------------------------------------------------

test('a closed holding keeps the figure of the years it was held', () => {
  isRate(of([asset({ closed: 1 })], [
    op('buy', START, 100000, units('10')),
    op('sell', YEAR_1, 110000, units('10')),
  ], [price('2022-06-01', '105')]), 0.10);
  isRate(of([account({ closed: 1 })],
    [op('buy', START, 100000), op('sell', YEAR_1, 110000)],
    [price(YEAR_1, '0')]), 0.10);
});

// --- all together ------------------------------------------------------------------

test('moving the money to another fund is one investment', () => {
  // 1000.00 becomes 1100.00 in the first, and 1210.00 in the second.
  const ops = [
    op('buy', START, 100000, units('10')),
    op('sell', YEAR_1, 110000, units('10')),
    op('buy', YEAR_1, 110000, { ...units('10'), asset_id: 'a2' }),
  ];
  isRate(of([asset(), asset({ id: 'a2' })], ops, [price(YEAR_2, '121', 'a2')]), 0.10);
});

test('several holdings are weighed by the money in them', () => {
  // 1000.00 at 10% and 3000.00 at 20%: 700.00 on 4000.00.
  isRate(of([asset(), asset({ id: 'a2' })], [
    op('buy', START, 100000, units('10')),
    op('buy', START, 300000, { ...units('10'), asset_id: 'a2' }),
  ], [price(YEAR_1, '110'), price(YEAR_1, '360', 'a2')]), 0.175);
});

test('each holding ends on the day of its own last price', () => {
  // Both at 10%, one of them last priced a year before the other.
  isRate(of([asset(), asset({ id: 'a2' })], [
    op('buy', START, 100000, units('10')),
    op('buy', START, 100000, { ...units('10'), asset_id: 'a2' }),
  ], [price(YEAR_1, '110'), price(YEAR_2, '121', 'a2')]), 0.10);
});

test('a holding without a price is left out, not counted as earning nothing', () => {
  isRate(of([asset(), asset({ id: 'a2' })], [
    op('buy', START, 100000, units('10')),
    op('buy', START, 900000, { ...units('10'), asset_id: 'a2' }),
  ], [price(YEAR_1, '110')]), 0.10);
});

test('an old house does not vouch for a new fund', () => {
  // Valued once, years ago: it has no result, so it adds no time either. What
  // would help is a new value for it.
  const house = account({ id: 'a2', asset_class: 'property' });
  assert.deepEqual(of([asset(), house], [op('buy', '2026-06-01', 100000, units('10'))],
    [price(START, '200000', 'a2'), price('2026-06-29', '103')]), NEEDS_PRICE);
});

test('the order the records arrive in does not matter', () => {
  const ops = [op('buy', START, 100000), op('buy', YEAR_1, 100000),
    op('sell', '2023-06-01', 30000), op('dividend', '2023-12-31', 1000)];
  const prices = [price(YEAR_1, '1100'), price(YEAR_2, '1980')];
  assert.deepEqual(of([account()], ops, prices),
    of([account()], ops.slice().reverse(), prices.slice().reverse()));
});

// --- where there is no answer --------------------------------------------------------

test('with no records there is nothing to say', () => {
  assert.deepEqual(yearlyReturn([], []), NOTHING);
  assert.deepEqual(of([asset()], [], []), NOTHING);
  assert.deepEqual(of([account()], [], []), NOTHING);
  assert.deepEqual(of([asset()], [], [price(START, '10')]), NOTHING);
});

test('records no rate can explain get none', () => {
  // A dividend two years before the first purchase.
  assert.deepEqual(of([asset()], [op('dividend', START, 1000),
    op('buy', YEAR_2, 100000, units('10'))], [price('2025-06-01', '110')]), NOTHING);
  // In 1000.00, out 2300.00, in 1320.00 and all of that lost. Rates of 10% and
  // of 20% both fit, and the household is 20.00 down: neither would be true.
  assert.deepEqual(of([account()], [op('buy', START, 100000),
    op('sell', YEAR_1, 230000), op('buy', YEAR_2, 132000)],
  [price(YEAR_2, '0')]), NOTHING);
});

test('of several rates that fit, the nearest to zero is given', () => {
  // In 1000.00, out 3650.00, in 4415.00, out 1771.00, a year apart: 10%, 15%
  // and 40% all fit.
  isRate(of([account()], [op('buy', START, 100000), op('sell', YEAR_1, 365000),
    op('buy', YEAR_2, 441500), op('sell', addDays(START, 1095), 177100)],
  [price(addDays(START, 1095), '0')]), 0.10);
});

test('steep rates and long times still come out', () => {
  // A thousand times as much in a year.
  isRate(of([account()], [op('buy', START, 100)], [price(YEAR_1, '1000')]), 999);
  // One cent left of a million after thirty years, and the other way round.
  const thirty = addDays('1994-01-01', 365 * 30);
  const down = of([account()], [op('buy', '1994-01-01', 100000000)], [price(thirty, '0.01')]);
  assert.ok(Math.abs(down.rate - (1e-8 ** (1 / 30) - 1)) < 1e-9, `${down.rate}`);
  const up = of([account()], [op('buy', '1994-01-01', 1)], [price(thirty, '1000000')]);
  assert.ok(Math.abs(up.rate - (1e8 ** (1 / 30) - 1)) < 1e-9, `${up.rate}`);
});

test('an asset of one unit is worth its whole price', () => {
  // The helpers above lean on it: 1100 typed for an account is 1100.00.
  assert.equal(ONE_UNIT, parseQuantity('1'));
});
