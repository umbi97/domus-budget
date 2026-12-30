// What a bank's file says, whichever bank it is.
//
// No two write it the same way: other columns under other names, lines about the
// account before the table, money out as a minus, in a column of its own, or as
// a letter. So nothing here knows any bank. It looks at what is in the columns
// and at what they are called, proposes how to read them, and whoever knows the
// file has the last word: see the layout below.

import { readCsv, SEPARATORS, textOf } from './csv.js';
import { normalize } from './data.js';
import { MAX_AMOUNT_CENTS } from './formula.js';
import { CURRENCIES, decimalSeparator, getLocale } from './i18n.js';
import { daysInMonth } from './util.js';
import { Unreadable } from './unreadable.js';
import { readXlsx } from './xlsx.js';

/**
 * @typedef {string | number} Cell
 *
 * @typedef {{ index: number, title: string, sample: string }} Column
 *
 * @typedef {{ rows: Cell[][], columns: Column[], signature: string }} Table
 *   `signature` is the same for every file made the same way.
 *
 * @typedef {'signed' | 'flipped' | 'two' | 'marked'} How
 *   Where it says whether money came in or went out: a minus for what went out;
 *   a minus for what came in, as on a card statement; one column for each; one
 *   column with the amount and another that says which.
 *
 * @typedef {{
 *   day: number, order: 'dmy' | 'mdy', how: How,
 *   amount: number, other: number, name: number, details: number,
 * }} Layout
 *   Which column is which; -1 for none. `amount` is what went out when there are
 *   two, and `other` is what came in, or the one that says which.
 *
 * @typedef {{
 *   line: number, day: string, cents: number, name: string, details: string,
 *   currency: string, problem: '' | 'day' | 'amount' | 'zero',
 * }} Item
 *   One movement. Below zero is money that went out.
 */

/** More than a household moves in years. */
export const MAX_ROWS = 5000;
export const MAX_BYTES = 10 * 1024 * 1024;

/* --- one cell ------------------------------------------------------------- */

const MONTHS = {
  jan: 1, gen: 1, feb: 2, mar: 3, apr: 4, may: 5, mag: 5, jun: 6, giu: 6, jul: 7, lug: 7,
  aug: 8, ago: 8, sep: 9, set: 9, oct: 10, ott: 10, nov: 11, dec: 12, dic: 12,
};
// Only a time can follow a date. A text that starts with one is not a date.
const TIME = String.raw`(?:[t\s,]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:[.,]\d+)?\s*(?:z|utc|[ap]m|[+-]\d{2}:?\d{2})?)?$`;
const pattern = (start) => new RegExp(`^${start}${TIME}`);
const YEAR_FIRST = pattern(String.raw`(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})`);
const YEAR_LAST = pattern(String.raw`(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})`);
const DAY_NAMED = pattern(String.raw`(\d{1,2})[-/.\s]*([a-z]{3,})[.,]?[-/.\s]*(\d{4}|\d{2})`);
const NAMED_DAY = pattern(String.raw`([a-z]{3,})[.\s]*(\d{1,2}),?\s+(\d{4})`);
const TOGETHER = /^((?:19|20)\d{2})(\d{2})(\d{2})$/;

function dayOf(year, month, day) {
  const [y, m, d] = [Number(year) + (String(year).length === 2 ? 2000 : 0), Number(month), Number(day)];
  if (y < 1970 || y > 2100 || !(m >= 1 && m <= 12) || d < 1 || d > daysInMonth(y, m)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The day in a cell, as 2026-12-31, or null.
 * @param {Cell | undefined} cell
 * @param {'dmy' | 'mdy'} [order] Of a date all in figures, the year last.
 */
export function readDay(cell, order = 'dmy') {
  const text = normalize(String(cell ?? '')).trim();
  let found = YEAR_FIRST.exec(text) ?? TOGETHER.exec(text);
  if (found) return dayOf(found[1], found[2], found[3]);
  found = YEAR_LAST.exec(text);
  if (found) {
    return order === 'dmy'
      ? dayOf(found[3], found[2], found[1]) : dayOf(found[3], found[1], found[2]);
  }
  found = DAY_NAMED.exec(text);
  if (found) return dayOf(found[3], MONTHS[found[2].slice(0, 3)], found[1]);
  found = NAMED_DAY.exec(text);
  return found && dayOf(found[3], MONTHS[found[1].slice(0, 3)], found[2]);
}

const CODE = `(?:${CURRENCIES.join('|')})`;
const AROUND = new RegExp(`[\\s']|\\p{Sc}|^${CODE}|(?<=^[+-])${CODE}|${CODE}$`, 'gu');

// "€ −1.234,50", "(12.50)", "12,50-", "EUR 12": the sign, and the figure alone.
function bare(cell) {
  let text = cell.trim().replace(/[\u2212\u2012\u2013]/g, '-').replace(AROUND, '');
  let sign = 1;
  if (/^\(.*\)$/.test(text)) { sign = -1; text = text.slice(1, -1); }
  if (/^[+-]/.test(text)) { if (text[0] === '-') sign = -sign; text = text.slice(1); }
  else if (/[+-]$/.test(text)) { if (text.endsWith('-')) sign = -sign; text = text.slice(0, -1); }
  return /^[\d.,]*\d[\d.,]*$/.test(text) ? { sign, text } : null;
}

/**
 * The amount in a cell, in cents, or null.
 * @param {Cell | undefined} cell
 * @param {'.' | ','} decimal What stands before the cents.
 */
export function readCents(cell, decimal) {
  let value;
  if (typeof cell === 'number') value = cell;
  else {
    const found = bare(cell ?? '');
    if (!found) return null;
    const [whole, cents = '', ...more] = found.text.split(decimal);
    if (more.length || !/^\d*$/.test(cents) || !/^(\d*|\d{1,3}([.,]\d{3})+)$/.test(whole)) return null;
    value = found.sign * Number(`${whole.replace(/[.,]/g, '') || '0'}.${cents || '0'}`);
  }
  const cents = Math.round(value * 100);
  // Not -0, which is another value to whatever compares the two.
  return Math.abs(cents) > MAX_AMOUNT_CENTS || !Number.isFinite(cents) ? null : cents || 0;
}

const isDay = (cell) => readDay(cell, 'dmy') !== null || readDay(cell, 'mdy') !== null;
const isAmount = (cell) => readCents(cell, '.') !== null || readCents(cell, ',') !== null;

/* --- one column ----------------------------------------------------------- */

/**
 * What stands before the cents, in amounts written the same way. "1.234" alone
 * could be either: the others say, and if none does, the language of the app.
 * @param {(Cell | undefined)[]} cells
 * @returns {'.' | ','}
 */
export function decimalOf(cells) {
  const votes = { '.': 0, ',': 0 };
  for (const cell of cells) {
    const text = typeof cell === 'string' && bare(cell)?.text;
    if (!text) continue;
    const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
    if (last < 0) continue;
    const mark = text[last];
    const other = mark === '.' ? ',' : '.';
    if (text.includes(other)) votes[mark] += 1;
    else if (text.indexOf(mark) !== last) votes[other] += 1;
    else if (!/^\d{1,3}[.,]\d{3}$/.test(text)) votes[mark] += 1;
  }
  if (votes['.'] === votes[',']) return decimalSeparator === ',' ? ',' : '.';
  return votes['.'] > votes[','] ? '.' : ',';
}

/**
 * Whether the day or the month comes first. Not `sure` when every date in the
 * column can be read both ways: somebody has to say.
 * @param {(Cell | undefined)[]} cells
 * @returns {{ order: 'dmy' | 'mdy', sure: boolean }}
 */
export function orderOf(cells) {
  const dates = cells.map((cell) => YEAR_LAST.exec(normalize(String(cell ?? '')).trim())).filter(Boolean);
  if (dates.some((found) => Number(found[1]) > 12)) return { order: 'dmy', sure: true };
  if (dates.some((found) => Number(found[2]) > 12)) return { order: 'mdy', sure: true };
  return { order: getLocale() === 'en-US' ? 'mdy' : 'dmy', sure: !dates.length };
}

/* --- the table in a file --------------------------------------------------- */

const isEntry = (row) => row.some(isDay) && row.some((cell) => !isDay(cell) && isAmount(cell));

/** The cells of a file: every way of cutting a text, every sheet of a workbook.
 * @param {Uint8Array} bytes
 * @returns {Promise<Cell[][][]>}
 */
async function tablesIn(bytes) {
  const starts = (...wanted) => wanted.every((byte, i) => bytes[i] === byte);
  if (starts(0x50, 0x4b)) return readXlsx(bytes);
  // What Excel wrote until 2003, and still does around a workbook with a password.
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Unreadable('oldExcel');
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new Unreadable('notTable');
  const text = textOf(bytes);
  // Many banks call a web page .xls, and Excel opens it.
  if (/^\s*<(!doctype|html|table|\?xml|meta|head)/i.test(text)) throw new Unreadable('oldExcel');
  return SEPARATORS.filter((one) => text.includes(one)).map((one) => readCsv(text, one));
}

const count = (list, test) => list.reduce((sum, one) => sum + (test(one) ? 1 : 0), 0);

/** A title as it is compared: no accents, no capitals, no underscores. */
const plain = (title) => normalize(String(title)).replace(/[\s_\-.:/]+/g, ' ').trim();

/**
 * The movements in a file, still as cells.
 * @param {Uint8Array} bytes
 * @returns {Promise<Table>}
 */
export async function openFile(bytes) {
  if (bytes.length > MAX_BYTES) throw new Unreadable('tooLarge');
  let best = [];
  let most = 0;
  for (const rows of await tablesIn(bytes)) {
    const entries = count(rows, isEntry);
    if (entries > most) { best = rows; most = entries; }
  }
  if (!most) throw new Unreadable('noEntries');
  if (most > MAX_ROWS) throw new Unreadable('tooLarge');
  return tableOf(best);
}

/**
 * Finds where the table starts. Above it there can be the name of the bank, the
 * account, the balance; the titles are the last line of words before the days.
 * @param {Cell[][]} rows
 * @returns {Table}
 */
export function tableOf(rows) {
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const places = Array.from({ length: width }, (_, i) => i);
  const days = places.map((i) => count(rows, (row) => isDay(row[i])));
  const main = days.indexOf(Math.max(...days));

  const isTitles = (row) => typeof row[main] === 'string' && !!row[main] && !isDay(row[main])
    && count(row, (cell) => cell !== '') >= 2
    && !row.some((cell) => typeof cell === 'number' || (cell !== '' && (isDay(cell) || isAmount(cell))));
  let titles = null;
  let most = 0;
  rows.forEach((row, at) => {
    if (!isTitles(row)) return;
    const next = rows.findIndex((one, i) => i > at && isTitles(one));
    const under = count(rows.slice(at + 1, next < 0 ? undefined : next), (one) => isDay(one[main]));
    if (under > most) { titles = row; most = under; }
  });

  // Printed again on every page, they are titles there too.
  const line = (row) => row.map(plain).join('|');
  const head = titles && line(titles);
  const first = titles ? rows.findIndex((row) => line(row) === head) + 1
    : rows.findIndex((row) => isDay(row[main]));
  const body = rows.slice(first).filter((row) => line(row) !== head);
  return {
    rows: body,
    columns: places.map((index) => ({
      index,
      title: String(titles?.[index] ?? ''),
      sample: String(body.find((row) => (row[index] ?? '') !== '')?.[index] ?? ''),
    })).filter((one) => one.title || one.sample),
    signature: head || `${width}`,
  };
}

/* --- which column is which ------------------------------------------------- */

// What columns are called, in the two languages of the app, from the best match
// to the worst. The balance after each movement is an amount too, and never the
// one wanted.
const DAYS = [
  /operazione|transaction|esecuzione/, /contabil|book|registrazione|complet|post/,
  /^(data|date|giorno|day)$/, /^(?!.*(valuta|value|start)).*(data|date|giorno)/, /./,
];
const OUT = /uscit|addebit|\bdare\b|debit|money out|paid out|withdraw|spese|\bout\b/;
const IN = /entrat|accredit|\bavere\b|credit|money in|paid in|deposit|\bin\b/;
const AMOUNTS = [/importo|amount|ammontare|somma/, /valore|value|total/, /./];
const NOT_AMOUNTS = /saldo|balance|disponib|commission|iban|original|numero|number|\bcod|\b(fees?|cambio|rate|carta|card|id|abi|cab)\b/;
const NAMES = [
  /partner|payee|beneficiar|contropart|counterpart|merchant|esercente|ordinante|recipient|soggetto|subject/,
  /complet|estes|full/, /descri/, /operazione|transaction/,
  /causale|dettagl|detail|memo|reason|reference|note|text|testo|nome|name/, /./,
];
const DETAILS = [
  /descri/, /causale|dettagl|detail|memo|reason|reference|note|text|testo/,
];
const WENT_OUT = new Set(['d', 'dare', 'debit', 'dr', 'addebito', 'uscita', 'uscite', 'out', '-', 'expense', 'spesa']);
const CAME_IN = new Set(['a', 'c', 'avere', 'credit', 'cr', 'accredito', 'entrata', 'entrate', 'in', '+', 'income']);
const isMark = (cell) => WENT_OUT.has(plain(cell) || cell) || CAME_IN.has(plain(cell) || cell);

/**
 * How to read a table, as far as it can be told. Where it cannot, -1.
 * @param {Table} table
 * @returns {Layout}
 */
export function guessLayout({ rows, columns }) {
  const looked = columns.map((column) => {
    const cells = rows.map((row) => row[column.index] ?? '').filter((cell) => cell !== '');
    const days = count(cells, isDay);
    return {
      ...column,
      said: plain(column.title),
      cells,
      isDays: days * 2 >= cells.length && days > 0,
      isAmounts: days === 0 && count(cells, isAmount) * 2 >= cells.length && cells.length > 0,
      isMarks: cells.length * 2 >= rows.length && cells.every(isMark),
      different: new Set(cells.map(String)).size,
    };
  });
  const pick = (candidates, wanted) => {
    for (const words of wanted) {
      const found = candidates.find((one) => words.test(one.said || 'x'));
      if (found) return found;
    }
    return undefined;
  };

  const day = pick(looked.filter((one) => one.isDays), DAYS);
  const amounts = looked.filter((one) => one.isAmounts && !NOT_AMOUNTS.test(one.said));
  const out = amounts.find((one) => OUT.test(one.said));
  const income = amounts.find((one) => IN.test(one.said) && one !== out);
  const mark = looked.find((one) => one.isMarks);
  const one = pick(amounts, AMOUNTS) ?? looked.find((column) => column.isAmounts);
  const signs = (one?.cells ?? []).map((cell) => (
    Math.sign(readCents(cell, '.') ?? readCents(cell, ',') ?? 0)));
  const [minus, plus] = [count(signs, (sign) => sign < 0), count(signs, (sign) => sign > 0)];

  // The same words on every line say nothing: the holder of the account.
  const texts = looked.filter((column) => column !== day && column !== mark && !column.isDays
    && !column.isAmounts && column.cells.length > 0
    && (column.different > 1 || column.cells.length < 3) && !NOT_AMOUNTS.test(column.said)
    && !/^(valuta|divisa|currency|ccy|stato|state|status)$/.test(column.said));
  const name = pick(texts, NAMES);
  const details = pick(texts.filter((column) => column !== name), DETAILS);

  let how = /** @type {How} */ ('signed');
  if (out && income) how = 'two';
  else if (one && mark && !minus) how = 'marked';
  // There are far more payments than anything else, in an account as on a card. A
  // card writes them without a minus, and has one where the bill was paid.
  else if (plus > minus * 2) how = 'flipped';
  return {
    day: day?.index ?? -1,
    order: orderOf(day?.cells ?? []).order,
    how,
    amount: (how === 'two' ? out : one)?.index ?? -1,
    other: (how === 'two' ? income : how === 'marked' ? mark : undefined)?.index ?? -1,
    name: name?.index ?? -1,
    details: details?.index ?? -1,
  };
}

/** Whether there is enough in a layout to read the table by it.
 * @param {Layout} layout
 */
export const isComplete = ({ day, how, amount, other, name }) => (
  day >= 0 && amount >= 0 && name >= 0
  && ((how !== 'two' && how !== 'marked') || (other >= 0 && other !== amount)));

/* --- the movements -------------------------------------------------------- */

const tidy = (cell) => String(cell ?? '').replace(/\s+/g, ' ').trim();

/**
 * The movements of a table. A line with neither a day nor an amount is not one:
 * a total, or a note at the foot of the page.
 * @param {Table} table
 * @param {Layout} layout
 * @returns {Item[]}
 */
export function readItems({ rows, columns }, layout) {
  const { day, order, how, amount, other, name, details } = layout;
  const used = how === 'two' ? [amount, other] : [amount];
  const decimal = decimalOf(rows.flatMap((row) => used.map((i) => row[i])));
  const read = (row, i) => readCents(row[i], decimal);
  // What went out can be written with a minus also in a column of its own.
  const usual = new Map(used.map((i) => {
    const signs = rows.reduce((sum, row) => sum + Math.sign(read(row, i) ?? 0), 0);
    return [i, signs < 0 ? -1 : 1];
  }));
  const centsOf = (row) => {
    const first = read(row, amount);
    if (how === 'signed') return first;
    if (how === 'flipped') return first === null ? null : -first || 0;
    if (how === 'two') {
      const second = read(row, other);
      if (first === null && second === null) return null;
      return (second ?? 0) * usual.get(other) - (first ?? 0) * usual.get(amount) || 0;
    }
    const mark = plain(row[other] ?? '') || String(row[other] ?? '');
    if (first === null || !isMark(mark)) return null;
    return WENT_OUT.has(mark) ? -Math.abs(first) || 0 : Math.abs(first);
  };
  const currency = columns.find(({ title }) => /^(valuta|divisa|currency|ccy)$/.test(plain(title)))?.index;

  const items = [];
  rows.forEach((row, line) => {
    const date = readDay(row[day], order);
    const cents = centsOf(row);
    if (date === null && cents === null) return;
    const [who, more] = [tidy(row[name]), tidy(row[details])];
    const code = tidy(row[currency]);
    items.push({
      line,
      day: date ?? '',
      cents: cents ?? 0,
      // "Total" is often written where the others have a date.
      name: who || more || (date === null ? tidy(row[day]) : ''),
      details: who && more !== who ? more : '',
      currency: /^[A-Z]{3}$/.test(code) ? code : '',
      problem: date === null ? 'day' : cents === null ? 'amount' : cents === 0 ? 'zero' : '',
    });
  });
  return items;
}
