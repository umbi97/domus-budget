// The periods the statistics can be read over, and what each is compared with.

import { addDays, todayIso } from './util.js';

export const PRESETS = ['7d', '30d', '90d', '12m', 'ytd', 'prev', 'custom'];

const DAYS = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };

/** Both ends included. `custom` is what somebody chose by hand, if they have. */
export function periodOf(preset, custom, today = todayIso()) {
  const year = Number(today.slice(0, 4));
  if (preset === 'ytd') return { from: `${year}-01-01`, to: today };
  if (preset === 'prev') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  if (preset === 'custom' && custom) return custom;
  return { from: addDays(today, 1 - (DAYS[preset] || DAYS['30d'])), to: today };
}

/**
 * What a period is measured against: the same number of days just before it, or
 * for a calendar year the same days of the year before. A January set against
 * the end of December would only say that Christmas is over.
 */
export function periodBefore(preset, { from, to }) {
  if (preset === 'ytd' || preset === 'prev') {
    const yearBefore = (iso) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    return { from: yearBefore(from), to: yearBefore(to) };
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

/** How much a figure moved, as a fraction of what it was. Null when it was
    nothing: there is no percentage of zero. */
export const change = (now, before) => (
  before ? (now - before) / Math.abs(before) : null);
