// What the investment records add up to: holdings, cost, value, gains.
//
// Pure functions — no DOM, no IndexedDB, no i18n. That is deliberate and it is
// the point of this file: the money arithmetic in views/stats.js is tangled
// into the DOM that displays it and so has never had a test, and this is the
// same kind of arithmetic on figures nobody can check by eye. Everything here
// is reachable from `node --test`, and tests/js/portfolio.test.mjs holds it.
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
    const ops = (opsByAsset.get(asset.id) || []).slice().sort(byOperationOrder);

    let quantityMicro = tracked ? 0 : ONE_UNIT;
    let costBasisCents = 0;
    let netContributedCents = 0;
    let realizedCents = 0;
    let incomeCents = 0;
    let tradeFeesCents = 0;
    let chargesCents = 0;

    for (const op of ops) {
      const amount = op.amount_cents || 0;
      const fees = op.fees_cents || 0;
      if (op.kind === 'buy') {
        // Commission paid on the way in is part of what the holding cost.
        costBasisCents += amount;
        netContributedCents += amount;
        tradeFeesCents += fees;
        if (tracked) quantityMicro += op.quantity_micro || 0;
      } else if (op.kind === 'sell') {
        tradeFeesCents += fees;
        netContributedCents -= amount;
        if (tracked) {
          const sold = Math.min(op.quantity_micro || 0, quantityMicro);
          const costOfSold = proportionCents(costBasisCents, sold,
                                             quantityMicro);
          realizedCents += amount - costOfSold;
          costBasisCents -= costOfSold;
          quantityMicro -= sold;
        } else {
          // A withdrawal from an account is not a gain: it takes back what was
          // paid in. The cost can go below zero once more has been taken out
          // than put in, and that is the honest figure — it says the account
          // has returned more than it was given.
          costBasisCents -= amount;
        }
      } else if (op.kind === 'dividend') {
        incomeCents += amount;
        if (!tracked) {
          // Interest on an account is credited *into* it: the balance goes up,
          // and the next valuation says so. Counting it only as income would
          // then count it twice — once there and once as the gap between cost
          // and value. It belongs in the basis, which for a single-unit asset
          // is book value rather than a purchase price. It is deliberately not
          // added to netContributedCents: the household did not pay it in, and
          // that is the figure the paid-in line is drawn from.
          //
          // A share's dividend is the other case — cash that leaves the
          // position — so for a tracked asset this does not apply.
          costBasisCents += amount;
        }
      } else if (op.kind === 'fee') {
        // A charge that buys nothing: custody, account keeping. Kept apart from
        // trade commissions, which are already inside the cost above — adding
        // it there would raise the cost of units it never bought.
        chargesCents += amount;
      }
    }

    const price = priceAsOf(pricesByAsset.get(asset.id) || [], asOf);
    // Whether there is anything here at all. A tracked asset holds units or it
    // does not; a single-unit asset holds one unit by definition, so "empty"
    // has to mean nothing has happened to it and nobody has valued it —
    // otherwise a savings account created a minute ago reports itself as an
    // open position that nobody has priced.
    const held = tracked ? quantityMicro !== 0
      : ops.length > 0 || price !== null;
    const priced = price !== null && held;
    // Never valued: the holding is carried at what it cost. Showing zero would
    // be a lie of a different size, and showing nothing loses the position.
    const value = priced
      ? valueCents(quantityMicro, price.unit_price_micro_cents)
      : costBasisCents;

    positions.push({
      asset,
      tracked,
      held,
      quantityMicro,
      costBasisCents,
      netContributedCents,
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
      stale: priced && price.date < staleBefore,
      operations: ops,
    });
  }

  return positions;
}

const sum = (positions, field) =>
  positions.reduce((total, p) => total + p[field], 0);

export function portfolioTotals(positions) {
  const open = positions.filter((p) => p.held);
  return {
    valueCents: sum(positions, 'valueCents'),
    costBasisCents: sum(positions, 'costBasisCents'),
    netContributedCents: sum(positions, 'netContributedCents'),
    unrealizedCents: sum(positions, 'unrealizedCents'),
    realizedCents: sum(positions, 'realizedCents'),
    incomeCents: sum(positions, 'incomeCents'),
    tradeFeesCents: sum(positions, 'tradeFeesCents'),
    chargesCents: sum(positions, 'chargesCents'),
    totalReturnCents: sum(positions, 'totalReturnCents'),
    openCount: open.length,
    // For the honesty badge: a total built partly out of prices nobody has
    // refreshed says so, rather than presenting itself as today's.
    unpricedCount: open.filter((p) => !p.priced).length,
    staleCount: open.filter((p) => p.stale).length,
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
      // The bucket today falls in, which is what `incomplete` means everywhere
      // else in the app (bucketize in views/stats.js dims the same one). Not
      // "its closing date has not arrived": that would call the last day of the
      // month finished while it is still being lived through.
      incomplete: key === currentKey,
    };
  });
}
