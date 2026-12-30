// Shared helpers: ids, timestamps, locale-aware formatting.

import { getLocale, getCurrency, t } from './i18n.js';

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function nowIso() {
  return new Date().toISOString();
}

export function todayIso() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

// --- Date arithmetic ---------------------------------------------------------
// Always local: `new Date().toISOString()` would shift the day backwards for
// every hour the reader runs ahead of UTC (a date entered just after midnight
// would come out as "yesterday").

export function daysInMonth(year, month) { // month 1-12
  return new Date(year, month, 0).getDate();
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const shifted = new Date(y, m - 1, d + days);
  return [
    shifted.getFullYear(),
    String(shifted.getMonth() + 1).padStart(2, '0'),
    String(shifted.getDate()).padStart(2, '0'),
  ].join('-');
}

// A bare date is read as UTC, where every day has 24 hours: in local time the one
// the clocks change on does not, and the count would come out a fraction short.
export function daysBetween(from, to) {
  return (Date.parse(to) - Date.parse(from)) / 86400000;
}

// Calendar-month step, clamped to the target month's length so the day never
// overflows (31 Jan + 1 month → 28 Feb, not 3 Mar).
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(d, daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Built once, at load: the language and currency cannot change without a
// reload (see setLanguage in i18n.js), so there is nothing to invalidate.
const moneyFmt = new Intl.NumberFormat(getLocale(), {
  style: 'currency',
  currency: getCurrency(),
  // Some languages start grouping at five digits. In a column of amounts that
  // sets 5879,28 under 11.826,55, and the two are hard to compare.
  useGrouping: 'always',
});

// With the minus sign the rest of the screen uses, where most languages would
// write a hyphen: expenses can be below zero too, next to a balance that is.
export function formatMoney(cents) {
  return moneyFmt.format((cents || 0) / 100).replace('-', '−');
}

const dateFmt = new Intl.DateTimeFormat(getLocale(), {
  day: '2-digit', month: '2-digit', year: 'numeric',
});
const dateLongFmt = new Intl.DateTimeFormat(getLocale(), {
  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric',
});
const monthFmt = new Intl.DateTimeFormat(getLocale(), { month: 'long', year: 'numeric' });
const monthShortFmt = new Intl.DateTimeFormat(getLocale(), { month: 'short' });
const percentFmt = new Intl.NumberFormat(getLocale(), {
  style: 'percent', maximumFractionDigits: 1,
});

export function formatDate(iso) {
  if (!iso) return t('common.emptyValue');
  return dateFmt.format(new Date(iso + 'T00:00:00'));
}

export function formatDateLong(iso) {
  if (!iso) return t('common.emptyValue');
  return dateLongFmt.format(new Date(iso + 'T00:00:00'));
}

// Of a yyyy-mm.
export function formatMonth(month) {
  return monthFmt.format(new Date(`${month}-01T00:00:00`));
}

// month is 1-12. Any day-of-month formats the same short name.
export function formatMonthShort(month) {
  return monthShortFmt.format(new Date(2000, month - 1, 1));
}

// `ratio` is a fraction, not an already-multiplied percentage. The minus sign is
// the one amounts have.
export function formatPercent(ratio) {
  return percentFmt.format(Number.isFinite(ratio) ? ratio : 0).replace('-', '−');
}

// Equal split in integer cents; remainder cents go to the first users.
export function splitEqually(amountCents, userIds) {
  const n = userIds.length;
  const base = Math.trunc(amountCents / n);
  let remainder = amountCents - base * n;
  return userIds.map((userId) => {
    const extra = remainder > 0 ? 1 : remainder < 0 ? -1 : 0;
    remainder -= extra;
    return { user_id: userId, share_cents: base + extra };
  });
}

export function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
