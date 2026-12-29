// Time buckets: month, four-month quarter, year.
//
// Lifted out of views/stats.js when the portfolio needed the same grid to plot
// value over time. Two screens deriving the same buckets from two copies of
// this arithmetic is how they end up disagreeing about which month a date falls
// in; and out here it can be tested, which inside a view it could not.
//
// Keys are identifiers, not labels: "2026-03", "2026-Q1", "2026". Only
// bucketLabel translates, and only at the moment of display.

import { formatMonthShort, daysInMonth } from './util.js';
import { t } from './i18n.js';

export function bucketKey(date, granularity) {
  if (granularity === 'year') return date.slice(0, 4);
  if (granularity === 'quad') {
    const month = Number(date.slice(5, 7));
    return `${date.slice(0, 4)}-Q${Math.ceil(month / 4)}`;
  }
  return date.slice(0, 7);
}

export function bucketLabel(key, granularity, multiYear) {
  if (granularity === 'year') return key;
  if (granularity === 'quad') {
    const [year, q] = key.split('-Q');
    return `${t(`stats.quad.${q}`)} ${year.slice(2)}`;
  }
  const label = formatMonthShort(Number(key.slice(5, 7)));
  return multiYear ? `${label} ${key.slice(2, 4)}` : label;
}

export function bucketKeysBetween(from, to, granularity) {
  const keys = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00`);
  const seen = new Set();
  while (cursor <= end) {
    const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-01`;
    const key = bucketKey(iso, granularity);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return keys;
}

// The first calendar day a bucket covers.
export function bucketStartDate(key, granularity) {
  if (granularity === 'year') return `${key}-01-01`;
  if (granularity === 'quad') {
    const [year, q] = key.split('-Q');
    const month = Number(q) * 4 - 3;   // January, May, September
    return `${year}-${String(month).padStart(2, '0')}-01`;
  }
  return `${key}-01`;
}

// The last calendar day a bucket covers. A holding is worth what it was worth
// at the close of the period, so the value series is sampled here.
export function bucketEndDate(key, granularity) {
  if (granularity === 'year') return `${key}-12-31`;
  const pad = (n) => String(n).padStart(2, '0');
  if (granularity === 'quad') {
    const [year, q] = key.split('-Q');
    const month = Number(q) * 4;  // Q1 ends in April, Q2 in August, Q3 in December
    return `${year}-${pad(month)}-${daysInMonth(Number(year), month)}`;
  }
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return `${key}-${daysInMonth(year, month)}`;
}
