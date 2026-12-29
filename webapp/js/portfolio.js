// What the investment records add up to: holdings, cost, value, gains.
//
// Pure functions — no DOM, no IndexedDB, no i18n. That is deliberate and it is
// the point of this file: these are figures nobody can check by eye. Everything
// here is reachable from `node --test`, and tests/js/portfolio.test.mjs holds it.
//
// The conventions the whole module rests on:
//
//   amount_cents  the cash that actually moved, the figure on the bank
//                 statement. A buy of 250.00 with 1.00 of commission is one
//                 movement of 251.00 out, with fees_cents = 100.
//   fees_cents    how much of that movement was commission.
//   kind          the direction. Money is never negative here; a sale is a
//                 `kind`, not a minus sign.
//
// Cost basis is **average cost**, not FIFO: on a sale the cost that leaves is
// the average of the holding at that moment. FIFO would be the right answer for
// a tax return and the wrong amount of machinery for a household ledger —
// stated here because the two give different realized gains and nobody should
// have to read the code to find out which one they are looking at.
//
// A gain is one figure everywhere: totalReturnCents, which is what the holding
// is up or down by, what sales have already brought in, and dividends, less
// charges. The summary, the list and the months of the chart all show it.

import { valueCents, proportionCents } from './units.js';
import { todayIso, addDays } from './util.js';
import { bucketKey, bucketEndDate } from './buckets.js';

// One unit, in micro-units. A single-unit asset — a deposit account, a
// property — holds exactly this much for ever, so its unit price is its whole
// value and the multiplication in valueCents is a no-op.
export const ONE_UNIT = 1000000;

// A price older than this is still shown, but shown as what it is.
export const STALE_AFTER_DAYS = 7;

// The asset classes the app knows, as identifiers — English everywhere, like
// `direction` and `invoice_type`. The server holds the same set in
// sync.ASSET_CLASSES.
//
// The order is also the palette order (assetClassSlot below), so reshuffling it
// repaints every chart. Append, do not reorder.
export const ASSET_CLASSES = ['etf', 'fund', 'equity', 'bond', 'crypto',
  'cash', 'property', 'other'];

// Palette slot for a class, so its colour follows the class itself and not its
// rank in a sorted list — crypto overtaking bonds must not swap the two
// colours. Same rule the categories use (taxonomy.js).
export function assetClassSlot(assetClass) {
  const index = ASSET_CLASSES.indexOf(assetClass);
  return (index < 0 ? ASSET_CLASSES.length - 1 : index) % 8;
}

// Date order, then the two tiebreakers that make it deterministic: two devices
// must reduce the same operations to the same average cost, and `date` alone
// leaves same-day buys in whatever order IndexedDB returned them.
function byOperationOrder(a, b) {
  return String(a.date).localeCompare(String(b.date))
    || String(a.created_at || '').localeCompare(String(b.created_at || ''))
    || String(a.id).localeCompare(String(b.id));
}

// Whether interest and charges happen *inside* a single-unit asset. A bank adds
// the interest to the balance and takes its fee out of it, so the next valuation
// already contains both. The rent of a house and its service charges do not
// touch what the house is worth: that money moves through the current account.
function settlesInside(asset) {
  return asset.quantity_tracked === 0 && asset.asset_class !== 'property';
}

// What an operation does to the balance of a single-unit asset.
function balanceEffect(op, inside) {
  const amount = op.amount_cents || 0;
  const fees = op.fees_cents || 0;
  if (op.kind === 'buy') return amount - fees;
  if (op.kind === 'sell') return -(amount + fees);
  if (!inside) return 0;
  return op.kind === 'dividend' ? amount : -amount;
}

/**
 * The first sale, in date order, of more units than were held at that moment:
 * `{ op, heldMicro }`, or null when every sale is covered.
 *
 * The whole sequence is checked, not only the last sale: moving a purchase to a
 * later date, or making it smaller, can leave a sale that was fine without the
 * units it sold.
 */
export function findOversell(ops) {
  let heldMicro = 0;
  for (const op of ops.slice().sort(byOperationOrder)) {
    const quantity = op.quantity_micro || 0;
    if (op.kind === 'buy') heldMicro += quantity;
    else if (op.kind === 'sell') {
      if (quantity > heldMicro) return { op, heldMicro };
      heldMicro -= quantity;
    }
  }
  return null;
}

// Latest price known on or before `asOf`, or null when the asset has never
// been valued.
function priceAsOf(valuations, asOf) {
  let best = null;
  for (const v of valuations) {
    if (v.date > asOf) continue;
    if (!best || v.date > best.date
        || (v.date === best.date && v.updated_at > best.updated_at)) {
      best = v;
    }
  }
  return best;
}

/**
 * One position per asset, in the order the assets were given.
 *
 * Every asset passed in comes back, closed ones included: what belongs in a
 * total and what belongs in a list are the caller's question, and a closed
 * asset still carries the gains it realized while it was open.
 *
 * `userId` of '' means the whole household. Filtering by a person keeps the
 * assets marked as theirs and drops the household's own, the same way a
 * per-person figure in the statistics counts only that person's shares.
 */
export function buildPositions(assets, txs, valuations, options = {}) {
  const {
    userId = '', asOf = todayIso(), staleAfterDays = STALE_AFTER_DAYS,
  } = options;

  const opsByAsset = new Map();
  for (const tx of txs) {
    if (tx.date > asOf) continue;   // the future is not held yet
    if (!opsByAsset.has(tx.asset_id)) opsByAsset.set(tx.asset_id, []);
    opsByAsset.get(tx.asset_id).push(tx);
  }
  const pricesByAsset = new Map();
  for (const v of valuations) {
    if (!pricesByAsset.has(v.asset_id)) pricesByAsset.set(v.asset_id, []);
    pricesByAsset.get(v.asset_id).push(v);
  }

  const staleBefore = addDays(asOf, -staleAfterDays);
  const positions = [];

  for (const asset of assets) {
    if (userId && asset.user_id !== userId) continue;

    const tracked = asset.quantity_tracked !== 0;
    const inside = settlesInside(asset);
    const ops = (opsByAsset.get(asset.id) || []).slice().sort(byOperationOrder);
    const prices = pricesByAsset.get(asset.id) || [];
    const price = priceAsOf(prices, asOf);

    let quantityMicro = tracked ? 0 : ONE_UNIT;
    let costBasisCents = 0;
    let realizedCents = 0;
    let incomeCents = 0;
    let tradeFeesCents = 0;
    let chargesCents = 0;
    let oversoldMicro = 0;
    // Every time the household put money in or took it back, by date.
    const contributions = [];

    // An account or a house that was valued before anything was recorded about
    // it was already there. Nobody said what it cost, so its first value is
    // where it starts: with a cost of zero, all of it would count as a gain.
    if (!tracked) {
      const first = prices.filter((v) => v.date <= asOf)
        .reduce((a, v) => (!a || v.date < a.date ? v : a), null);
      if (first && !ops.some((op) => op.date <= first.date)) {
        const cents = valueCents(ONE_UNIT, first.unit_price_micro_cents);
        costBasisCents += cents;
        contributions.push({ date: first.date, cents });
      }
    }

    for (const op of ops) {
      const amount = op.amount_cents || 0;
      const fees = op.fees_cents || 0;
      if (op.kind === 'buy') {
        // Commission paid on the way in is part of what the holding cost.
        costBasisCents += amount;
        contributions.push({ date: op.date, cents: amount });
        tradeFeesCents += fees;
        if (tracked) quantityMicro += op.quantity_micro || 0;
      } else if (op.kind === 'sell') {
        tradeFeesCents += fees;
        if (tracked) {
          // The form refuses to sell more than is held, but two devices that
          // were offline can still do it between them. The units nobody had
          // bring in nothing here: counted, their price would all be gain. The
          // position says it is oversold until the records are put right.
          const quantity = op.quantity_micro || 0;
          const sold = Math.min(quantity, quantityMicro);
          const received = sold === quantity
            ? amount : proportionCents(amount, sold, quantity);
          const costOfSold = proportionCents(costBasisCents, sold,
                                             quantityMicro);
          realizedCents += received - costOfSold;
          costBasisCents -= costOfSold;
          quantityMicro -= sold;
          oversoldMicro += quantity - sold;
          contributions.push({ date: op.date, cents: -received });
        } else {
          // A withdrawal from an account is not a gain: it takes back what was
          // paid in. The cost can go below zero once more has been taken out
          // than put in, and that is the honest figure — it says the account
          // has returned more than it was given.
          costBasisCents -= amount;
          contributions.push({ date: op.date, cents: -amount });
        }
      } else if (op.kind === 'dividend') {
        incomeCents += amount;
        // Interest on an account is credited *into* it: the balance goes up,
        // and the next valuation says so. Counting it only as income would then
        // count it twice — once there and once as the gap between cost and
        // value. It belongs in the basis, which for an account is book value
        // rather than a purchase price. It is deliberately not a contribution:
        // the household did not pay it in, and that is the figure the paid-in
        // line is drawn from.
        //
        // A share's dividend and the rent of a house are the other case, cash
        // that is paid out: it changes neither what is held nor what it cost.
        if (inside) costBasisCents += amount;
      } else if (op.kind === 'fee') {
        // A charge that buys nothing: custody, account keeping. Kept apart from
        // trade commissions, which are already inside the cost above — adding
        // it there would raise the cost of units it never bought.
        chargesCents += amount;
        // Taken out of the balance, so out of the book value too: the same rule
        // as interest, in the other direction.
        if (inside) costBasisCents -= amount;
      }
    }

    const priced = price !== null;
    // Never valued: the holding is carried at what it cost. Showing zero would
    // be a lie of a different size, and showing nothing loses the position.
    let value = costBasisCents;
    if (priced) {
      value = valueCents(quantityMicro, price.unit_price_micro_cents);
      if (!tracked) {
        // The price of a single-unit asset is its whole balance, on the day it
        // was typed in. What happened after that day has moved the balance;
        // what happened on it is already inside. Never below zero: more taken
        // out than the last balance is interest nobody has recorded yet.
        const since = ops.filter((op) => op.date > price.date)
          .reduce((total, op) => total + balanceEffect(op, inside), 0);
        value = Math.max(0, value + since);
      }
    }

    // Whether there is anything here at all. A tracked asset holds units or it
    // does not. A single-unit asset always holds its one unit, so for that one
    // the question is whether the unit is worth anything: an account created a
    // minute ago, or emptied before being closed, is not.
    const held = tracked ? quantityMicro !== 0 : value !== 0;
    if (!tracked && priced && !held) {
      // Emptied. What is left of the cost is the result, with the sign turned:
      // below zero, the account gave back more than it was given.
      realizedCents -= costBasisCents;
      costBasisCents = 0;
    }
    const netContributedCents = contributions
      .reduce((total, c) => total + c.cents, 0);

    positions.push({
      asset,
      tracked,
      held,
      quantityMicro,
      costBasisCents,
      netContributedCents,
      contributions,
      oversoldMicro,
      valueCents: value,
      unrealizedCents: priced ? value - costBasisCents : 0,
      realizedCents,
      incomeCents,
      tradeFeesCents,
      chargesCents,
      totalReturnCents: (priced ? value - costBasisCents : 0)
        + realizedCents + incomeCents - chargesCents,
      unitPriceMicroCents: price ? price.unit_price_micro_cents : null,
      priceDate: price ? price.date : null,
      priceSource: price ? price.source : null,
      priced,
      // A price from before the window is shown, and shown as old.
      stale: priced && held && price.date < staleBefore,
      operations: ops,
    });
  }

  return positions;
}

const sum = (positions, field) =>
  positions.reduce((total, p) => total + p[field], 0);

/**
 * The most the household had in at any one time.
 *
 * This is what a gain is a percentage *of*. Not what is still invested: selling
 * nine tenths of a holding would make the same gain look ten times bigger. Not
 * the sum of every purchase either: moving 1000.00 from one fund to another
 * would count it twice and halve the return.
 *
 * Read at the end of each day, so that a sale and the purchase it pays for on
 * the same date are one step and not a peak in between.
 */
function peakContributed(positions) {
  const byDate = new Map();
  for (const { contributions } of positions) {
    for (const { date, cents } of contributions) {
      byDate.set(date, (byDate.get(date) || 0) + cents);
    }
  }
  let balance = 0;
  let peak = 0;
  for (const date of [...byDate.keys()].sort()) {
    balance += byDate.get(date);
    peak = Math.max(peak, balance);
  }
  return peak;
}

export function portfolioTotals(positions) {
  const open = positions.filter((p) => p.held);
  const totalReturnCents = sum(positions, 'totalReturnCents');
  const peakContributedCents = peakContributed(positions);
  return {
    valueCents: sum(positions, 'valueCents'),
    costBasisCents: sum(positions, 'costBasisCents'),
    netContributedCents: sum(positions, 'netContributedCents'),
    unrealizedCents: sum(positions, 'unrealizedCents'),
    realizedCents: sum(positions, 'realizedCents'),
    incomeCents: sum(positions, 'incomeCents'),
    tradeFeesCents: sum(positions, 'tradeFeesCents'),
    chargesCents: sum(positions, 'chargesCents'),
    totalReturnCents,
    peakContributedCents,
    // Not annualised: that is a different figure, and showing this one as if it
    // were would be a lie. Null when nothing was ever paid in.
    returnRatio: peakContributedCents > 0
      ? totalReturnCents / peakContributedCents : null,
    openCount: open.length,
    // For the honesty badge: a total built partly out of prices nobody has
    // refreshed says so, rather than presenting itself as today's.
    unpricedCount: open.filter((p) => !p.priced).length,
    staleCount: open.filter((p) => p.stale).length,
    oversoldCount: positions.filter((p) => p.oversoldMicro > 0).length,
  };
}

// Value by asset class, largest first, for the allocation donut. Classes are
// identifiers here; the view translates them.
export function allocationByClass(positions) {
  const byClass = new Map();
  for (const p of positions) {
    if (p.valueCents <= 0) continue;   // nothing to give a slice of the ring
    const key = p.asset.asset_class || 'other';
    const current = byClass.get(key) || { assetClass: key, valueCents: 0, count: 0 };
    current.valueCents += p.valueCents;
    current.count += 1;
    byClass.set(key, current);
  }
  const total = [...byClass.values()].reduce((s, c) => s + c.valueCents, 0);
  return [...byClass.values()]
    .map((c) => ({ ...c, share: total ? c.valueCents / total : 0 }))
    .sort((a, b) => b.valueCents - a.valueCents);
}

/**
 * Value and money-paid-in at the close of each bucket.
 *
 * Re-evaluates the whole portfolio once per bucket rather than trying to carry
 * a running total forward: at household scale that is a few hundred operations
 * over a few dozen buckets, and it reuses exactly the code the position list is
 * built with instead of a second implementation that can disagree with it.
 */
export function valueSeries(assets, txs, valuations, keys, granularity,
                            options = {}) {
  const today = options.asOf || todayIso();
  const currentKey = bucketKey(today, granularity);
  return keys.map((key) => {
    const end = bucketEndDate(key, granularity);
    // The bucket in progress is worth what it is worth now, not at a date that
    // has not arrived.
    const asOf = end > today ? today : end;
    const totals = portfolioTotals(
      buildPositions(assets, txs, valuations, { ...options, asOf }),
    );
    return {
      key,
      asOf,
      valueCents: totals.valueCents,
      netContributedCents: totals.netContributedCents,
      totalReturnCents: totals.totalReturnCents,
      // The bucket today falls in, which is what `incomplete` means everywhere
      // else in the app (bucketize in views/stats.js dims the same one). Not
      // "its closing date has not arrived": that would call the last day of the
      // month finished while it is still being lived through.
      incomplete: key === currentKey,
    };
  });
}
