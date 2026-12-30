// How much somebody means to spend in a month, and how that is going.
//
// Pure functions — no DOM, no IndexedDB — for the reason flows.js is: these are
// figures on the Statistics screen, and tests/js/targets.test.mjs holds them.
//
// A target is for the household or for one person, and for one category or for
// everything spent. It holds from its month on, until the next one for the same
// person and category. So changing one leaves the months before it as they were,
// and one comes to an end with a target of 0, not by being deleted: that would
// bring back the one before it.
//
// What counts as spent is what the Statistics count: refunds come off it, and
// for one person it is their share. See flows.js.

import { bucketEndDate, bucketStartDate } from './buckets.js';
import { flowsBetween, sumBy } from './flows.js';
import { addMonths } from './util.js';

/** In place of a category: everything spent in the month. */
export const EVERYTHING = '';

export const monthOf = (day) => day.slice(0, 7);
export const stepMonth = (month, by) => monthOf(addMonths(`${month}-01`, by));

/** The days of a month, both ends included. */
export const daysOf = (month) => ({
  from: bucketStartDate(month, 'month'), to: bucketEndDate(month, 'month'),
});

/** The one there can be for a person, a category and a month. The id says so, so
    that two devices setting it apart from each other agree on one. */
export const targetId = (userId, categoryId, month) => (
  `target:${userId}:${categoryId}:${month}`);

/** The targets of one person, or of the household (''), in one month:
    category id → cents. */
export function targetsIn(rows, userId, month) {
  const latest = new Map();
  for (const row of rows) {
    if (row.user_id !== userId || row.month > month) continue;
    const other = latest.get(row.category_id);
    if (!other || row.month > other.month) latest.set(row.category_id, row);
  }
  return new Map([...latest.values()]
    .filter((row) => row.amount_cents > 0)
    .map((row) => [row.category_id, row.amount_cents]));
}

const spentIn = (flows, categoryId) => sumBy(categoryId === EVERYTHING
  ? flows : flows.filter((flow) => flow.category_id === categoryId), 'expense');

/**
 * @typedef {{ category_id: string, target: number, spent: number, left: number,
 *   part: number, filled: number, mark: number | null }} Standing
 */

/**
 * How each target of a month stands: the one for everything first, then the
 * categories in their own order. One whose category is gone is left out: there
 * is nothing to call it by, and nothing more is filed under it.
 *
 * `left` is below zero once more was spent. `filled` is how much of the bar that
 * is, and `mark` where the target falls on it once the bar is as long as what
 * was spent: null until then.
 *
 * @returns {Standing[]}
 */
export function standing(targets, flows, categories, month) {
  const spending = flowsBetween(flows, daysOf(month));
  return [EVERYTHING, ...categories.map((one) => one.id)]
    .filter((id) => targets.has(id))
    .map((id) => {
      const target = targets.get(id);
      const spent = spentIn(spending, id);
      const over = spent > target;
      return {
        category_id: id,
        target,
        spent,
        left: target - spent,
        part: Math.max(0, spent) / target,
        filled: over ? 1 : Math.max(0, spent) / target,
        mark: over ? target / spent : null,
      };
    });
}

const LOOKED_BACK = 3;

/**
 * What is spent in a month as a rule: the average of the three before this one,
 * or of as many as there are since the first expense. `cents` is by category id,
 * and `months` how many it is over: none in the first month of a budget.
 */
export function usual(flows, month) {
  const spending = flows.filter((flow) => flow.kind === 'expense');
  const first = spending.reduce(
    (least, flow) => (flow.date < least ? flow.date : least), `${month}-01`);
  const months = [];
  for (let back = 1; back <= LOOKED_BACK; back += 1) {
    const one = stepMonth(month, -back);
    if (one >= monthOf(first)) months.push(one);
  }
  const cents = new Map();
  if (!months.length) return { months: 0, cents };
  const looked = flowsBetween(spending, {
    from: daysOf(months[months.length - 1]).from, to: daysOf(months[0]).to,
  });
  const ids = new Set(looked.map((flow) => flow.category_id));
  for (const id of [EVERYTHING, ...ids]) {
    if (id !== undefined) cents.set(id, Math.round(spentIn(looked, id) / months.length));
  }
  return { months: months.length, cents };
}

/**
 * What to write when the targets of a person go from `was` to `now`, from
 * `month` on. Only those somebody changed: a form that was open while another
 * device set a target must not put the old one back.
 */
export function changed(was, now, userId, month) {
  return [...new Set([...was.keys(), ...now.keys()])]
    .filter((id) => (was.get(id) ?? 0) !== (now.get(id) ?? 0))
    .map((id) => ({
      id: targetId(userId, id, month),
      user_id: userId,
      category_id: id,
      month,
      amount_cents: now.get(id) ?? 0,
    }));
}
