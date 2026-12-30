// The numbers of the budget, to use them elsewhere: all of it as one file, or what
// the ledger shows as a table. Neither is a backup: the one that can be put back is
// made on the server (manage.py backup).

import { placedRow, placer } from './categories.js';
import { writeCsv } from './csv.js';
import { activeBudget, getAll, getLive, TABLES } from './db.js';
import { decimalSeparator, t } from './i18n.js';
import { kindOf } from './kinds.js';
import { nowIso } from './util.js';
import { writeXlsx } from './workbook.js';

export async function exportBudget() {
  const dump = { exported_at: nowIso(), budget: (await activeBudget()).name };
  // With the names the app shows, also right after a category was renamed.
  const place = placer(await getLive('categories'));
  for (const table of TABLES) {
    // budget_id is this device's own way of telling its budgets apart, and
    // means nothing anywhere else.
    dump[table] = (await getAll(table)).map(
      ({ budget_id, ...row }) => (row.deleted ? row : placedRow(table, row, place)));
  }
  return dump;
}

// Below zero is money that went out, so that the column adds up to the balance.
function transactionTable(rows, users) {
  const known = new Set(users.map((user) => user.id));
  const sign = (row) => (row.direction === 'income' ? 1 : -1);
  const partsOf = (row, wanted) => row.shares.filter(({ user_id }) => wanted(user_id));
  const paid = (row, shares) => (shares.length
    ? { cents: sign(row) * shares.reduce((sum, one) => sum + one.share_cents, 0) } : '');
  // Somebody removed from the household still has a part in what is from before.
  const others = rows.some((row) => partsOf(row, (id) => !known.has(id)).length);
  return [
    [t('add.date'), t('movements.filter.kind'), t('add.amount'), t('add.subject'), t('add.description'),
      t('add.category'), t('add.subcategory'),
      ...users.map((user) => t('export.partOf', { name: user.name })),
      ...(others ? [t('export.partOfOthers')] : [])],
    ...rows.map((row) => [
      { day: row.date }, t(`add.${kindOf(row)}`), { cents: sign(row) * row.amount_cents },
      row.subject, row.description, row.category, row.subcategory,
      ...users.map((user) => paid(row, partsOf(row, (id) => id === user.id))),
      ...(others ? [paid(row, partsOf(row, (id) => !known.has(id)))] : []),
    ]),
  ];
}

const nameIn = (users, id) => users.find((user) => user.id === id)?.name ?? '';

const TABLE_OF = {
  transaction: transactionTable,
  invoice: (rows, users) => [
    [t('movements.filter.number'), t('movements.filter.year'), t('export.issued'), t('export.paid'),
      t('add.amount'), t('add.subject'), t('common.notes'), t('movements.filter.kind'), t('add.person')],
    ...rows.map((row) => [
      row.number, row.year, { day: row.issue_date }, { day: row.payment_date ?? '' },
      { cents: row.amount_cents }, row.subject, row.notes ?? '',
      t(`movements.invoiceType.${row.invoice_type}`), nameIn(users, row.user_id),
    ]),
  ],
  contract: (rows, users) => [
    [t('export.paid'), t('add.amount'), t('movements.filter.contractor'), t('common.notes'),
      t('add.person')],
    ...rows.map((row) => [
      { day: row.payment_date }, { cents: row.amount_cents }, row.contractor, row.notes ?? '',
      nameIn(users, row.user_id),
    ]),
  ],
};

/**
 * Entries of one kind as a file for a spreadsheet, in the order they are given.
 * @param {'transaction' | 'invoice' | 'contract'} type
 * @param {any[]} rows
 * @param {{ id: string, name: string }[]} users
 * @returns {Promise<Uint8Array>}
 */
export const ledgerXlsx = (type, rows, users) => (
  writeXlsx(t(`export.file.${type}`), TABLE_OF[type](rows, users)));

const plain = (cell) => {
  if (typeof cell !== 'object') return String(cell);
  return 'day' in cell ? cell.day : (cell.cents / 100).toFixed(2).replace('.', decimalSeparator);
};

/**
 * The same as text, for programs that read no workbooks. Whoever opens it expects
 * what their own language writes, and that is taken to be the one of the app: where
 * cents come after a comma, cells cannot be cut at commas.
 * @param {'transaction' | 'invoice' | 'contract'} type
 * @param {any[]} rows
 * @param {{ id: string, name: string }[]} users
 */
export const ledgerCsv = (type, rows, users) => (
  writeCsv(TABLE_OF[type](rows, users).map((row) => row.map(plain)), decimalSeparator === ',' ? ';' : ','));
