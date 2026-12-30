// What the ledger shows: which entries pass the filters, in which order, and
// what they add up to.

import { normalize } from './data.js';
import { parseAmount } from './formula.js';
import { kindOf, sizeOf } from './kinds.js';

/** The day an entry belongs to, and where its texts are. */
const DATE = { transaction: 'date', invoice: 'issue_date', contract: 'payment_date' };
const WHO = { transaction: 'subject', invoice: 'subject', contract: 'contractor' };
const REST = { transaction: 'description', invoice: 'notes', contract: 'notes' };

export const dayOf = (type, row) => row[DATE[type]] || '';

const contains = (text, part) => normalize(text).includes(normalize(part));

// Wherever a word may be: nobody remembers which field they put it in.
function mentions(type, row, query) {
  const places = [row[WHO[type]], row[REST[type]]];
  if (type === 'transaction') places.push(row.category, row.subcategory);
  if (type === 'invoice') places.push(`${row.number}/${row.year}`);
  return contains(places.join('\n'), query.trim());
}

/** `filters` holds what was typed or chosen, as text; one left empty is off. */
export function passes(type, row, filters) {
  const on = (key) => filters[key] !== undefined && filters[key] !== '';
  const day = dayOf(type, row);
  if (on('query') && !mentions(type, row, filters.query)) return false;
  if (on('from') && day < filters.from) return false;
  if (on('to') && day > filters.to) return false;
  if (on('who') && !contains(row[WHO[type]], filters.who)) return false;
  if (on('text') && !contains(row[REST[type]], filters.text)) return false;
  if (on('person')) {
    const people = type === 'transaction'
      ? row.shares.map((share) => share.user_id) : [row.user_id];
    if (!people.includes(filters.person)) return false;
  }
  // Refunds are among the expenses, as they are in every total of them, and can
  // also be asked for by themselves.
  if (on('direction') && filters.direction !== row.direction
    && filters.direction !== kindOf(row)) return false;
  for (const key of ['category', 'subcategory', 'invoice_type']) {
    if (on(key) && row[key] !== filters[key]) return false;
  }
  for (const key of ['year', 'number']) {
    if (on(key) && row[key] !== Number(filters[key])) return false;
  }
  if (on('paid') && (filters.paid === 'paid') !== !!row.payment_date) return false;
  // One that is not an amount is not a limit either.
  const min = on('min') ? parseAmount(filters.min) : null;
  const max = on('max') ? parseAmount(filters.max) : null;
  return (min === null || sizeOf(row) >= min) && (max === null || sizeOf(row) <= max);
}

/** `sort` is `date-desc`, `date-asc`, `amount-desc` or `amount-asc`. */
export function sorted(type, rows, sort) {
  const [key, direction] = sort.split('-');
  const sign = direction === 'desc' ? -1 : 1;
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.slice().sort((a, b) => sign * (
    (key === 'amount' ? sizeOf(a) - sizeOf(b) : 0)
    || compare(dayOf(type, a), dayOf(type, b))
    // Within one day, in the order they were entered.
    || compare(a.created_at || '', b.created_at || '')
    || compare(a.id, b.id)));
}

/** Whole cents. An invoice nobody has paid is owed, and counts all the same; a
    refund is below zero, and comes off the expenses by itself. */
export function totalsOf(type, rows) {
  const totals = { count: rows.length, income: 0, expense: 0, balance: 0, unpaid: 0 };
  for (const row of rows) {
    if (type === 'transaction' && row.direction === 'expense') totals.expense += row.amount_cents;
    else totals.income += row.amount_cents;
    if (type === 'invoice' && !row.payment_date) totals.unpaid += row.amount_cents;
  }
  totals.balance = totals.income - totals.expense;
  return totals;
}

/** Consecutive rows of the same day, together: `rows` is sorted by date. */
export function byDay(type, rows) {
  const days = [];
  for (const row of rows) {
    const day = dayOf(type, row);
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(row);
  }
  return days;
}
