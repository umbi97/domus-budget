// How an amount is divided between the people it concerns.
//
// What is stored is what each of them pays, in cents, and the parts always add
// up to the amount exactly. How they were said, in money or as percentages, is
// not stored: an entry opened again shows the parts it has, and they keep their
// proportions if its amount changes. A repetition stores the proportions alone,
// since every occurrence is divided again.
//
// server/split.py divides by the same rule, for what an app that only knows
// equal parts has edited. tests/split-cases.json holds both to it.

import { normalizeNumber, parseAmount } from './formula.js';
import { decimalSeparator } from './i18n.js';

/**
 * How big a part is next to the others. Only the proportion counts: 7 and 3 are
 * the same as 70 and 30.
 * @typedef {{ user_id: string, weight: number }} Part
 * @typedef {{ user_id: string, share_cents: number }} Share
 * @typedef {'equal' | 'amounts' | 'percent'} How
 */

/**
 * What everyone pays of an amount, which is below zero for a refund. Each part
 * is cut down to the cent, and the cents left over go one by one to whoever lost
 * most of one; between equals, to the first in the list.
 * @param {number} cents
 * @param {Part[]} parts
 * @returns {Share[]}
 */
export function splitBy(cents, parts) {
  // Cents times weights is past what a number holds exactly.
  const size = BigInt(Math.abs(cents));
  const whole = parts.reduce((sum, { weight }) => sum + BigInt(weight), 0n);
  const cut = parts.map(({ weight }, place) => ({
    place, cents: (size * BigInt(weight)) / whole, lost: (size * BigInt(weight)) % whole,
  }));
  const left = Number(size - cut.reduce((sum, part) => sum + part.cents, 0n));
  const first = [...cut].sort((a, b) => (
    a.lost === b.lost ? a.place - b.place : a.lost > b.lost ? -1 : 1)).slice(0, left);
  for (const part of first) part.cents += 1n;
  return parts.map(({ user_id }, place) => {
    const share = Number(cut[place].cents);
    // Not -0, which is a different value to whatever compares the two.
    return { user_id, share_cents: cents < 0 && share ? -share : share };
  });
}

/**
 * Whether these are the parts an equal split gives, odd cents included.
 * @param {number[]} sizes
 */
export const areEqual = (sizes) => {
  const plain = sizes.map(Math.abs);
  return Math.max(...plain) - Math.min(...plain) <= 1;
};

const divisor = (a, b) => (b ? divisor(b, a % b) : a);

/**
 * The same proportions in the smallest numbers.
 * @param {Part[]} parts
 * @returns {Part[]}
 */
export function simplest(parts) {
  const by = parts.reduce((so, { weight }) => divisor(so, weight), 0) || 1;
  return parts.map(({ user_id, weight }) => ({ user_id, weight: weight / by }));
}

/* --- repetitions ---------------------------------------------------------- */

/**
 * The people of a repetition, as its template has them. When the parts are not
 * equal `user_ids` is left empty: an app from before version 1.5 reads nothing
 * else, and would register every occurrence in equal parts. Finding nobody, it
 * leaves them to an app that knows better.
 * @param {Part[]} parts
 * @returns {{ user_ids: string[], split?: Part[] }}
 */
export function peopleOf(parts) {
  return parts.every((part) => part.weight === parts[0].weight)
    ? { user_ids: parts.map((part) => part.user_id) }
    : { user_ids: [], split: simplest(parts) };
}

/**
 * What everyone pays of an occurrence. The part of somebody who has been removed
 * goes to the others, in proportion. Null when nobody is left.
 * @param {{ amount_cents: number, user_ids?: string[], split?: Part[] }} template
 * @param {Set<string>} alive
 * @returns {Share[] | null}
 */
export function occurrenceShares({ amount_cents, user_ids, split }, alive) {
  const parts = split ?? (user_ids ?? []).map((user_id) => ({ user_id, weight: 1 }));
  const present = parts.filter(({ user_id, weight }) => (
    alive.has(user_id) && Number.isInteger(weight) && weight > 0));
  return present.length ? splitBy(amount_cents, present) : null;
}

/* --- as it is typed ------------------------------------------------------- */

// A percentage is typed to the second decimal, and counted in hundredths.
const HUNDRED = 10000;

/**
 * "33,5" -> 3350; null when it is not a percentage.
 * @param {string} text
 * @returns {number | null}
 */
export function parsePercent(text) {
  const plain = normalizeNumber(text.replace(/[\s%]/g, ''));
  if (!/^\d+(\.\d{0,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100);
}

/** @param {number} hundredths */
export const formatPercentInput = (hundredths) => (
  String(hundredths / 100).replace('.', decimalSeparator));

/**
 * What stands in the field of a part. Money always with its cents: the parts are
 * read one under the other.
 * @param {How} how
 * @param {number} units
 */
export const formatPartInput = (how, units) => (how === 'percent'
  ? formatPercentInput(units) : (units / 100).toFixed(2).replace('.', decimalSeparator));

/**
 * What a form knows about a split. Parts nobody typed share what is left, in
 * proportion to `weights`: those the entry was stored with, or none, which is
 * the same for everybody.
 * @typedef {{
 *   how: How,
 *   typed: Record<string, string>,
 *   weights: Record<string, number>,
 * }} Split
 */

/** @type {Split} */
export const EQUALLY = { how: 'equal', typed: {}, weights: {} };

/**
 * How an entry that exists was divided.
 * @param {Share[]} shares
 * @returns {Split}
 */
export function splitOf(shares) {
  const sizes = shares.map((share) => Math.abs(share.share_cents));
  if (areEqual(sizes)) return EQUALLY;
  return {
    how: 'amounts',
    typed: {},
    weights: Object.fromEntries(shares.map((share, i) => [share.user_id, sizes[i]])),
  };
}

/**
 * The people of an entry in the order the household has them, whatever the order
 * the server sent them in: that is where the odd cents went when it was saved,
 * and where they go when it is saved again. Whoever is no longer in the
 * household comes last.
 * @param {Share[]} shares
 * @param {{ id: string }[]} household
 * @returns {string[]}
 */
export function peopleIn(shares, household) {
  const place = new Map(household.map(({ id }, i) => [id, i]));
  const of = (id) => place.get(id) ?? household.length;
  return shares.map((share) => share.user_id).sort((a, b) => of(a) - of(b));
}

// Somebody added to parts that exist counts as much as the others on average.
function weightsOf(people, known) {
  const had = people.map((id) => known[id]).filter((weight) => weight > 0);
  const average = had.length
    ? Math.max(1, Math.round(had.reduce((sum, weight) => sum + weight, 0) / had.length)) : 1;
  return people.map((id) => ({ user_id: id, weight: known[id] > 0 ? known[id] : average }));
}

/**
 * @typedef {{ why: 'unreadable' | 'nothing', user_id: string }
 *   | { why: 'over' | 'under', by: number }} Problem
 * `by` is in cents or in hundredths of a percent, as the parts are.
 */

/**
 * What a split comes to, while it is being typed.
 *
 * `units` is what stands in each field: cents, or hundredths of a percent. It is
 * empty until there is an amount to divide. `parts` is what to divide by, or
 * null while the parts typed do not make the whole.
 * @param {Split} split
 * @param {string[]} people
 * @param {number | null} size  The amount as typed, never below zero.
 * @returns {{ parts: Part[] | null, units: Map<string, number>, problem: Problem | null }}
 */
export function divide({ how, typed, weights }, people, size) {
  if (how === 'equal') {
    return { parts: weightsOf(people, {}), units: new Map(), problem: null };
  }
  const known = weightsOf(people, weights);
  const whole = how === 'percent' ? HUNDRED : size;
  const read = how === 'percent' ? parsePercent : parseAmount;
  const fixed = new Map(people.filter((id) => typed[id]?.trim())
    .map((id) => [id, read(typed[id])]));
  const open = known.filter((part) => !fixed.has(part.user_id));
  const wrong = (problem) => ({ parts: null, units: new Map(), problem });

  for (const [user_id, units] of fixed) {
    if (units === null || units < 0) return wrong({ why: 'unreadable', user_id });
    if (units === 0) return wrong({ why: 'nothing', user_id });
  }
  if (!whole || whole < 0) return { parts: null, units: new Map(), problem: null };

  const left = whole - [...fixed.values()].reduce((sum, units) => sum + units, 0);
  if (left < 0) return wrong({ why: 'over', by: -left });
  if (left === 0 && open.length) return wrong({ why: 'nothing', user_id: open[0].user_id });
  if (left > 0 && !open.length) return wrong({ why: 'under', by: left });

  const rest = new Map(open.length
    ? splitBy(left, open).map((share) => [share.user_id, share.share_cents]) : []);
  const units = new Map(people.map((id) => [id, fixed.get(id) ?? rest.get(id)]));
  const shared = open.reduce((sum, part) => sum + part.weight, 0) || 1;
  const parts = known.map(({ user_id, weight }) => {
    if (!fixed.size) return { user_id, weight };
    if (how === 'amounts') return { user_id, weight: units.get(user_id) };
    // Not from what the field shows, which is rounded: a third of what is left
    // is a third of it.
    return {
      user_id, weight: fixed.has(user_id) ? fixed.get(user_id) * shared : left * weight,
    };
  });
  return { parts, units, problem: null };
}

/**
 * The same split said another way: the parts stay as they were, for as long as
 * nobody types over them.
 * @param {Split} split
 * @param {How} how
 * @param {string[]} people
 * @param {number | null} size
 * @returns {Split}
 */
export function saidAs(split, how, people, size) {
  if (how === 'equal') return EQUALLY;
  const { parts } = divide(split, people, size);
  return {
    how,
    typed: {},
    weights: parts
      ? Object.fromEntries(parts.map((part) => [part.user_id, part.weight])) : split.weights,
  };
}
