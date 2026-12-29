// Automatic materialization of recurring records (rent, subscriptions...).
// A recurrence row is a synced template + cadence; each device walks the
// due dates and registers the missing occurrences locally. Occurrence ids
// are deterministic (`recurrenceId:date`) so devices catching up in parallel
// converge on the same rows under LWW instead of duplicating them, and the rows
// are stamped to lose to any edit, so one that catches up late changes nothing.

import {
  getLive, getById, putGenerated, getMeta, setMeta, deviceId, canEdit,
} from './db.js';
import { requestSync, syncNow } from './sync.js';
import { nextInvoiceNumber } from './data.js';
import { nowIso, todayIso, splitEqually, daysInMonth, addDays } from './util.js';
import { t } from './i18n.js';

// A function rather than a map: the stored value is the identifier, the
// label is looked up when it is about to be shown.
export function frequencyLabel(frequency) {
  return t(`frequency.${frequency}`);
}

export const TABLE_FOR = {
  transaction: 'transactions',
  invoice: 'invoices',
  contract: 'contracts',
};

const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// Occurrence n (0-based), always computed from the start anchor — never
// chained from the previous occurrence, so a start on the 31st clamps to
// each month's length (31 gen → 28 feb → 31 mar) without drifting.
// Weekly steps use UTC millisecond math to stay clear of DST edges.
export function occurrenceDate(rec, n) {
  const [y, m, d] = rec.start_date.split('-').map(Number);
  if (rec.frequency === 'weekly') {
    const t = new Date(Date.UTC(y, m - 1, d) + n * 7 * 86400000);
    return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  if (rec.frequency === 'monthly') {
    const months = y * 12 + (m - 1) + n;
    const yy = Math.floor(months / 12);
    const mm = (months % 12) + 1;
    return ymd(yy, mm, Math.min(d, daysInMonth(yy, mm)));
  }
  return ymd(y + n, m, Math.min(d, daysInMonth(y + n, m)));
}

// First occurrence strictly after `after`, or null when the recurrence
// has ended by then. Dates skipped by a reactivation (`resume_date`)
// don't count.
export function nextOccurrence(rec, after = todayIso()) {
  for (let n = 0; ; n += 1) {
    const date = occurrenceDate(rec, n);
    if (rec.end_date && date > rec.end_date) return null;
    if (rec.resume_date && date < rec.resume_date) continue;
    if (date > after) return date;
  }
}

// Safety net for the bounded walks below: 10.000 weekly steps are ~190 years,
// far past any plausible end date, so hitting it means malformed data.
const MAX_STEPS = 10000;

// Last occurrence a recurrence will ever register, i.e. the final date within
// `end_date`. Open-ended recurrences never expire → null.
export function lastOccurrence(rec) {
  if (!rec.end_date) return null;
  let last = null;
  for (let n = 0; n < MAX_STEPS; n += 1) {
    const date = occurrenceDate(rec, n);
    if (date > rec.end_date) break;
    if (rec.resume_date && date < rec.resume_date) continue;
    last = date;
  }
  return last;
}

// True when the family should decide whether to extend the recurrence or let
// it end: it is active, has an end date, and its last occurrence falls within
// `advanceDays` from today (or has already passed).
export function needsRenewalReview(rec, today = todayIso(), advanceDays = 0) {
  if (!rec.active || !rec.end_date) return false;
  const last = lastOccurrence(rec);
  // Nothing left to register at all (end before start, or entirely before a
  // reactivation): the recurrence is spent, review it as well.
  if (!last) return true;
  return addDays(last, -advanceDays) <= today;
}

async function buildOccurrence(rec, date, dev) {
  const t = rec.template;
  const meta = {
    id: `${rec.id}:${date}`,
    created_at: nowIso(),
    deleted: 0,
    device_id: dev,
  };
  if (rec.record_type === 'transaction') {
    const alive = new Set((await getLive('users')).map((u) => u.id));
    const userIds = (t.user_ids || []).filter((id) => alive.has(id));
    if (!userIds.length) return null; // every member removed: nothing to split
    return ['transactions', {
      ...meta,
      date,
      amount_cents: t.amount_cents,
      direction: t.direction,
      subject: t.subject || '',
      description: t.description || '',
      category_id: t.category_id || '',
      category: t.category,
      subcategory_id: t.subcategory_id || '',
      subcategory: t.subcategory,
      shares: splitEqually(t.amount_cents, userIds),
    }];
  }
  if (rec.record_type === 'invoice') {
    const year = Number(date.slice(0, 4));
    return ['invoices', {
      ...meta,
      user_id: t.user_id,
      year,
      // proposal like the manual form; the server still enforces uniqueness
      number: await nextInvoiceNumber(t.user_id, year),
      invoice_type: t.invoice_type,
      issue_date: date,
      amount_cents: t.amount_cents,
      subject: t.subject || '',
      payment_date: null, // generated invoices start unpaid
      notes: t.notes || '',
    }];
  }
  return ['contracts', {
    ...meta,
    user_id: t.user_id,
    payment_date: date,
    amount_cents: t.amount_cents,
    contractor: t.contractor || '',
    notes: t.notes || '',
  }];
}

// Walks every active recurrence from its per-device resume point through
// today and registers the missing occurrences. Idempotent: an occurrence
// that already exists — including edited rows and tombstones — is left
// untouched, so re-runs never overwrite or resurrect anything.
// Returns the number of records created.
//
// Read-only devices never materialize: the rows would be refused forever and
// meanwhile show up in this device's lists as movements nobody else has.
let running = false;

export async function materializeDue() {
  if (running) return 0;
  if (!await canEdit()) return 0;
  running = true;
  try {
    const today = todayIso();
    const recs = (await getLive('recurrences')).filter((r) => r.active);
    const dev = await deviceId();
    let created = 0;

    for (const rec of recs) {
      const memoKey = `recur:${rec.id}`;
      // resume point, invalidated when the recurrence itself changes so
      // edits (moved start, reactivation) trigger an idempotent rescan
      const memo = await getMeta(memoKey);
      const fromDate = (memo && memo.rec_updated_at === rec.updated_at)
        ? memo.until
        : rec.start_date;
      const horizon = rec.end_date && rec.end_date < today
        ? rec.end_date
        : today;
      let until = horizon;

      for (let n = 0; ; n += 1) {
        const date = occurrenceDate(rec, n);
        if (date > horizon) break;
        if (date < fromDate) continue;
        // a reactivated recurrence never back-fills the suspended period
        if (rec.resume_date && date < rec.resume_date) continue;
        const table = TABLE_FOR[rec.record_type];
        if (await getById(table, `${rec.id}:${date}`)) continue;
        const built = await buildOccurrence(rec, date, dev);
        if (!built) {
          // Nobody to split it between, or nobody yet: come back to it.
          if (date < until) until = date;
          continue;
        }
        if (await putGenerated(built[0], built[1])) created += 1;
      }
      await setMeta(memoKey, { until, rec_updated_at: rec.updated_at });
    }

    if (created) requestSync();
    return created;
  } finally {
    running = false;
  }
}

// Syncs, then registers what is due. In that order, because a recurrence may
// have been changed, suspended or deleted on another device since this one was
// last open, and generating from the copy it still has would add entries for
// something that no longer exists.
//
// Being offline is ordinary, and an address that no longer answers can take
// minutes to say so: after `patience` milliseconds this goes ahead with what
// the device knows. Returns the number of records created.
export async function catchUp({ patience = 4000 } = {}) {
  let timer;
  await Promise.race([
    syncNow(),
    new Promise((resolve) => { timer = setTimeout(resolve, patience); }),
  ]);
  clearTimeout(timer);
  return materializeDue();
}
