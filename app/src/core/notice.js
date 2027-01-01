// What a bank's notification says about a payment, whichever bank it is.
//
// A shortcut on the phone passes its text on, line by line: when it came, its
// title, its subtitle and what it says. No two banks word it the same way, so
// nothing here knows any: it looks for an amount next to a currency, for a date,
// and for what follows the word before a shop. What it does not find is left for
// somebody to fill in, and the payment is shown all the same.
//
// Pure functions, no DOM and no IndexedDB. What waits is in inbox.js.

import { CURRENCIES, getLocale } from './i18n.js';
import { descriptionOf, findings, fingerprint, gather, isImported, isNoticed, NOTICE } from './importing.js';
import { decimalOf, readCents, readDay } from './statement.js';

/**
 * @typedef {{ id: string, text: string, at: string, later?: boolean }} Notice
 *   As the server keeps it: `at` is when it got there.
 *
 * @typedef {{
 *   said: string, cents: number | null, currency: string, refund: boolean,
 *   shop: string, card: string, day: string, time: string, exact: boolean,
 * }} Reading
 *   `said` is the whole text, in one line, and '' if there is none. `exact` is
 *   when all that tells one payment from another is in it.
 *
 * @typedef {Reading & { id: string, notices: string[], later: boolean }} Payment
 *   `id` is the one its entry will have.
 */

// A phone number is passed on as a link, in one of two copies of the same text.
const MARKS = /<\/?[a-z][^<>]*>/gi;
const tidy = (text) => text.replace(MARKS, ' ').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

/* --- how much -------------------------------------------------------------- */

const SIGNS = { '€': 'EUR', '£': 'GBP', $: 'USD', '¥': 'JPY', EURO: 'EUR' };
const CODE = String.raw`(?:${CURRENCIES.join('|')}|euro)(?!\p{L})|[€£$¥]`;
const FIGURE = String.raw`\d[\d.,']*\d|\d`;
const WITH_CENTS = String.raw`\d[\d.,']*[.,]\d{2}(?!\d)`;
// In "card 1234 EUR 12,50" the currency goes with what comes after it, and in
// "12,50 EUR 29/12/26" with what comes before.
const MONEY = new RegExp([
  String.raw`(?<![\p{L}\p{N}])(${CODE})\s*(${FIGURE})`,
  String.raw`(${WITH_CENTS})\s*(${CODE})`,
  String.raw`(${FIGURE})\s*(${CODE})(?!\s*${WITH_CENTS})`,
].join('|'), 'giu');

// What is left on the card, or what the payment cost: an amount, and not this one.
const ANOTHER = /(?:saldo|disponibil\p{L}*|residu\p{L}*|plafond|commission\p{L}*|balance|available|limit\p{L}*|fees?)\P{N}{0,25}$/iu;

function centsOf(figure) {
  // Three digits after a mark are thousands, whatever the language: no money
  // in a notification has three after the cents.
  const thousands = /^\d{1,3}([.,])\d{3}$/.exec(figure)?.[1];
  const decimal = thousands ? (thousands === '.' ? ',' : '.') : decimalOf([figure]);
  return readCents(figure, decimal) || null;
}

/** The first amount that is not the balance; of two, the one in the currency of
    the household: what came off the account. */
function amountIn(said, own) {
  const found = [...said.matchAll(MONEY)].map((one) => {
    const [, before, after1, figure1, code1, figure2, code2] = one;
    const code = (before ?? code1 ?? code2).toUpperCase();
    return {
      cents: centsOf(after1 ?? figure1 ?? figure2), currency: SIGNS[code] ?? code,
      other: ANOTHER.test(said.slice(0, one.index)),
    };
  }).filter((one) => one.cents !== null && !one.other);
  return found.find((one) => one.currency === own) ?? found[0] ?? { cents: null, currency: '' };
}

/* --- when ------------------------------------------------------------------ */

const DATE = String.raw`(?<![\d.,/-])(?:\d{1,2}([/.-])\d{1,2}\1(?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})(?![\d/]|[.,-]\d)`;
const TIME = String.raw`(?:[\s,]+(?:(?:alle|ore|at)\s+)*(\d{1,2})[:.](\d{2})(?!\d))?`;
const WHEN = new RegExp(DATE + TIME, 'gi');
const ANY_TIME = /(?<![\d:.])(\d{1,2}):(\d{2})(?!\d)/;
const daysApart = (one, other) => Math.abs(Date.parse(one) - Date.parse(other)) / 864e5;

/** The day in a text, as one and as the other, where the month can come first:
    the one nearer to when the phone was told, and it was told at once. */
function dayOf(date, told) {
  const days = ['dmy', 'mdy'].map((order) => readDay(date, /** @type {'dmy' | 'mdy'} */ (order))).filter(Boolean);
  if (getLocale() === 'en-US') days.reverse();
  return days.sort((a, b) => daysApart(a, told) - daysApart(b, told))[0] ?? null;
}

const clock = (hour, minute) => (
  hour && Number(hour) < 24 && Number(minute) < 60 ? `${hour.padStart(2, '0')}:${minute}` : '');

/** The first date there is, with the time next to it or wherever else it is. */
function momentIn(said, told) {
  const [, hour, minute] = ANY_TIME.exec(said) ?? [];
  const elsewhere = clock(hour, minute);
  for (const [whole, , ...time] of said.matchAll(WHEN)) {
    const day = dayOf(whole.split(/[\s,]/)[0], told);
    if (day) return { day, time: clock(time[0], time[1]) || elsewhere };
  }
  return { day: told, time: elsewhere };
}

// "31 dic 2026, 12:10", "31 Dec 2026 at 12:10": a line that is a date and no more.
const dayAlone = (line) => readDay((line ?? '').replace(/\s(?:alle ore|alle|ore|at)\s/i, ' '));

const pad = (number) => String(number).padStart(2, '0');
function localDay(iso) {
  const date = new Date(iso);
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

/* --- where, and with what -------------------------------------------------- */

// Only as it is written in the middle of a sentence: in capitals AT is a town.
const BEFORE_SHOP = /(?<![\p{L}\p{N}])(?:[cC]\/[oO]|[Pp]resso|PRESSO|at)\s+(?!\d{1,2}[:.]\d)/u;
// Where the shop ends, if no date or amount has ended it before.
const SENTENCE = /[.;]\s+(?=\p{Lu}\p{Ll})|;/u;
const WITH_CARD = /\s+(?:con|with|using|tramite|on|from|dalla|sulla)\s+(?:(?:la|tua|sua|your|the|my)\s+)*(?:carta|card|bancomat|debit|credit)(?!\p{L}).*$/iu;
const LEFT_OVER = /(?:[\s,;:.–-]+(?:il|in data|del|di|per|on|the|for|of|alle|ore))*[\s,;:.–-]*$/u;
const LONGEST_SHOP = 80;

function shopIn(said) {
  const intro = BEFORE_SHOP.exec(said);
  if (!intro) return '';
  const rest = said.slice(intro.index + intro[0].length);
  const ends = [WHEN, MONEY, SENTENCE].map((one) => rest.search(one)).filter((at) => at >= 0);
  return rest.slice(0, Math.min(rest.length, ...ends))
    .replace(WITH_CARD, '').replace(LEFT_OVER, '').slice(0, LONGEST_SHOP).trim();
}

const CARD = /(?:[xX*•#]{2,}|\*|…|\.{3}|(?:termina(?:nte)?|ending|ends)(?:\s+(?:con|in|with))?)\s*(\d{4})(?!\d)/;
const REFUND = /(?<!\p{L})(?:storn\p{L}*|rimbors\p{L}*|riaccredit\p{L}*|refund\p{L}*|reversal|reversed)(?!\p{L})/iu;

/**
 * @param {Notice} notice
 * @param {string} own  The currency of the household.
 * @returns {Reading}
 */
export function readNotice({ text, at }, own) {
  const lines = text.split('\n').map(tidy);
  // The shortcut writes first when the phone was told. What the bank says about
  // the payment itself is better: this is there for when it says nothing.
  const first = lines.findIndex(Boolean);
  const told = dayAlone(lines[first]);
  const said = lines.filter((line, i) => line && !(told && i === first)).join(' ');
  const empty = !/[\p{L}\p{N}]/u.test(said);

  const { day, time } = momentIn(said, told ?? localDay(at));
  const { cents, currency } = amountIn(said, own);
  const shop = shopIn(said);
  return {
    said: empty ? '' : said,
    cents,
    currency,
    refund: REFUND.test(said),
    shop,
    card: CARD.exec(said)?.[1] ?? '',
    day,
    time,
    exact: !!(cents && shop && time),
  };
}

/* --- which payment it is --------------------------------------------------- */

/**
 * The id of a payment, and of its entry. It comes from what the payment is, so
 * that a bank that tells twice, or a notification opened again days later, or
 * the same card on two phones, all make one entry. What cannot be told apart
 * that well is never taken for another.
 * @param {Reading} reading
 * @param {string} noticeId
 * @param {string} budget  What every device calls this budget.
 */
export function paymentId({ exact, cents, currency, refund, shop, card, day, time }, noticeId, budget) {
  const facts = exact ? [cents, currency, refund, shop.toLowerCase(), card, day, time] : [noticeId];
  return `${NOTICE}${fingerprint([budget, ...facts].join('\n'))}`;
}

/**
 * The payments in what is waiting, in the order they came.
 * @param {Notice[]} notices
 * @param {string} budget
 * @param {string} own
 * @returns {Payment[]}
 */
export function paymentsIn(notices, budget, own) {
  const found = new Map();
  for (const notice of notices) {
    const reading = readNotice(notice, own);
    const id = paymentId(reading, notice.id, budget);
    const before = found.get(id);
    if (before) {
      before.notices.push(notice.id);
      before.later ||= !!notice.later;
    } else found.set(id, { ...reading, id, notices: [notice.id], later: !!notice.later });
  }
  return [...found.values()];
}

/* --- what its entry would be ------------------------------------------------ */

const movement = ({ id, cents, refund, shop, day }) => ({
  line: 0, id, day, cents: refund ? cents ?? 0 : -(cents ?? 0), name: shop, details: '', currency: '', problem: /** @type {''} */ (''),
});

/**
 * What the household would call it, and where it files it, as far as its entries
 * tell.
 * @param {Payment} payment
 * @param {ReturnType<typeof import('./importing.js').recall>} memory
 * @param {(memory: any) => { category: string, subcategory: string } | null} place
 */
export function proposal(payment, memory, place) {
  const kind = /** @type {'refund' | 'expense'} */ (payment.refund ? 'refund' : 'expense');
  if (!payment.shop) return { kind, name: '', category: '', subcategory: '', known: false };
  const [{ name, category, category_id, subcategory, subcategory_id, known }] = gather(
    [movement({ ...payment, cents: payment.cents ?? 1 })], memory, place);
  return { kind, name, category, category_id, subcategory, subcategory_id, known };
}

// The day on a payment is the day it was made. Somebody who typed it in wrote that
// day or the next. A bank's file, or a repetition (the ids with a colon), can have
// it days away. And one from another notification is another payment.
const near = ({ id }) => (isNoticed(id) ? -1 : isImported(id) || id.includes(':') ? 5 : 1);

/**
 * Which payments look like an entry that is there already, and which entry.
 * @param {Payment[]} payments
 * @param {{ transactions: any[], invoices: any[], contracts: any[] }} replica
 * @param {string} own
 */
export function lookAlikes(payments, replica, own) {
  const items = payments.filter((one) => one.cents !== null && one.currency === own).map(movement);
  return findings(items, replica, { near });
}

/**
 * What the entry says besides the name it has in the ledger: what the bank calls
 * the shop, which is how the next payment there is known, and what was paid in
 * another currency.
 * @param {Payment} payment
 * @param {string} subject
 * @param {string} [foreign]  The amount, written out, if it is in another one.
 */
export const noteOf = ({ shop }, subject, foreign) => (
  foreign ? descriptionOf('', { name: shop, details: foreign }) : descriptionOf(subject, { name: shop, details: '' }));
