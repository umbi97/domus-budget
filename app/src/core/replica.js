// The active budget as the screens read it: every live row, in memory.
//
// A screen draws from here and never waits for the database. After anything
// changes, a form saved or a sync that brought something, all of it is read
// again and replaced at once, so two parts of a screen cannot disagree.

import { placedRow, placer } from './categories.js';
import { getLive } from './db.js';
import { getCategoryRows } from './taxonomy.js';

// Members in the order they joined, which is the same on every device: it
// decides the pattern each of them is drawn with, and who gets the odd cent.
const bySeniority = (a, b) => (a.created_at || '').localeCompare(b.created_at || '')
  || a.id.localeCompare(b.id);

export async function readReplica() {
  const [
    categories, users, transactions, invoices, contracts, recurrences, assets,
    investment_transactions, valuations, targets,
  ] = await Promise.all([
    getCategoryRows(),
    ...['users', 'transactions', 'invoices', 'contracts', 'recurrences', 'assets',
      'investment_transactions', 'valuations', 'targets'].map(getLive),
  ]);
  // By the categories as they are now: one may have been renamed on this device
  // since the server last sent these.
  const place = placer(categories);
  const placed = (table, rows) => rows.map((row) => placedRow(table, row, place));
  return {
    categories,
    users: users.sort(bySeniority),
    transactions: placed('transactions', transactions),
    invoices,
    contracts,
    recurrences: placed('recurrences', recurrences),
    assets: assets.sort((a, b) => a.sort_order - b.sort_order || bySeniority(a, b)),
    investment_transactions,
    valuations,
    targets,
  };
}

// Reads overlap: a sync brings something while a form is being saved. One that
// started earlier may finish later, and what it read is older than what is
// already shown. It is dropped.
export function createStore(read) {
  let current = null;
  let asked = 0;
  let shown = 0;
  const listeners = new Set();
  return {
    current: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async refresh() {
      asked += 1;
      const turn = asked;
      const next = await read();
      if (turn < shown) return;
      shown = turn;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}
