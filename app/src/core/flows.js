// Income and expenses as one list, and what it adds up to.
//
// Pure functions — no DOM, no IndexedDB — for the reason portfolio.js is: these
// are the figures on the Statistics screen, and inside the view that draws them
// nothing could test them. tests/js/flows.test.mjs does.
//
// What counts as what:
//
//   an invoice    is income on the day it is paid. Until then it is in the
//                 unpaid list and nowhere else.
//   a contract    is income on its payment date.
//   one person    counts their share of an entry; their own invoices and
//                 contracts, whole.

import { todayIso } from './util.js';
import {
  bucketKey, bucketLabel, bucketKeysBetween, bucketStartDate, bucketEndDate,
} from './buckets.js';

export function buildFlows(transactions, invoices, contracts, userId = '') {
  const flows = [];
  for (const row of transactions) {
    let cents = row.amount_cents;
    if (userId) {
      const share = (row.shares || []).find((s) => s.user_id === userId);
      if (!share) continue;
      cents = share.share_cents;
    }
    flows.push({
      date: row.date, cents, kind: row.direction, source: 'transaction',
      category: row.category, subcategory: row.subcategory,
    });
  }
  for (const row of invoices) {
    if (!row.payment_date) continue;
    if (userId && row.user_id !== userId) continue;
    flows.push({
      date: row.payment_date, cents: row.amount_cents, kind: 'income',
      source: 'invoice',
    });
  }
  for (const row of contracts) {
    if (userId && row.user_id !== userId) continue;
    flows.push({
      date: row.payment_date, cents: row.amount_cents, kind: 'income',
      source: 'contract',
    });
  }
  return flows;
}

export const flowsBetween = (flows, { from, to }) =>
  flows.filter((f) => f.date >= from && f.date <= to);

export const sumBy = (flows, kind) =>
  flows.filter((f) => f.kind === kind).reduce((total, f) => total + f.cents, 0);

/**
 * One group per category, plus one for invoices and one for contracts, so that
 * the groups of a kind always add up to the total of that kind.
 *
 * Invoices and contracts have no category. `source` tells them from a category
 * somebody happened to call "Invoices", and is part of the key for that reason.
 */
export function byCategory(flows, kind) {
  const groups = new Map();
  for (const flow of flows) {
    if (flow.kind !== kind) continue;
    const key = flow.source === 'transaction'
      ? `category:${flow.category}` : flow.source;
    if (!groups.has(key)) {
      groups.set(key, {
        key, source: flow.source, category: flow.category, cents: 0,
        subcategories: new Map(),
      });
    }
    const group = groups.get(key);
    group.cents += flow.cents;
    if (flow.source === 'transaction') {
      group.subcategories.set(flow.subcategory,
        (group.subcategories.get(flow.subcategory) || 0) + flow.cents);
    }
  }
  return groups;
}

/**
 * The whole months (or four-month periods, or years) a chosen period touches,
 * and the days they cover.
 *
 * The period on screen starts and ends on any day: "last month" on 29 December
 * starts on 30 November. Cut at those days, a chart by month sets one day of
 * November beside all of December, and shows a collapse that never happened. So
 * a chart covers its months whole, and says which days that makes.
 *
 * `lastMonths` keeps only the latest that many when counting by month: twelve
 * months from one 29 December to the next touch thirteen of them.
 *
 * Today is the limit unless the period goes past it: the current month is
 * unfinished, not filled in with entries dated later on.
 */
export function chartWindow(period, granularity, options = {}) {
  const { lastMonths = 0, today = todayIso() } = options;
  let keys = bucketKeysBetween(period.from, period.to, granularity);
  if (lastMonths && granularity === 'month') keys = keys.slice(-lastMonths);
  const end = bucketEndDate(keys[keys.length - 1], granularity);
  return {
    keys,
    from: bucketStartDate(keys[0], granularity),
    to: end > today && period.to <= today ? today : end,
  };
}

export function bucketize(flows, span, granularity, options = {}) {
  const { today = todayIso() } = options;
  const { keys } = span;
  const multiYear = keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4);
  const todayKey = bucketKey(today, granularity);
  const totals = new Map(keys.map((key) => [key, { income: 0, expense: 0 }]));
  for (const flow of flowsBetween(flows, span)) {
    const bucket = totals.get(bucketKey(flow.date, granularity));
    if (bucket) bucket[flow.kind] += flow.cents;
  }
  return keys.map((key) => ({
    key,
    label: bucketLabel(key, granularity, multiYear),
    ...totals.get(key),
    // Keys sort as dates do, so this also covers a period still to come.
    incomplete: key >= todayKey,
  }));
}
