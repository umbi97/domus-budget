// Expiring recurrences: which ones need a decision (extend or end) and the
// per-device "remind me later" state.
//
// Everything is derived locally from the synced `recurrences` rows — no server
// call, no notification permission, works offline. A true system notification
// with the app closed would need Web Push (VAPID keys plus Google/Apple push
// endpoints and an Internet connection), which this project deliberately
// avoids: the notice lives inside the app instead.

import { getLive, getMeta, setMeta } from './db.js';
import { needsRenewalReview } from './recurring.js';
import { todayIso, addDays } from './util.js';

// How early the notice appears, counted from the last occurrence.
export const RENEWAL_ADVANCE_DAYS = 7;

// Default postponement of the notice for one recurrence.
export const RENEWAL_SNOOZE_DAYS = 7;

// The snooze map lives in the local `meta` store, which is never synced: a
// "later" on one phone must not silence the notice for the rest of the family.
const SNOOZE_KEY = 'renewal_snooze';

async function snoozeMap() {
  return (await getMeta(SNOOZE_KEY)) || {};
}

// Active recurrences whose end is due (or within RENEWAL_ADVANCE_DAYS),
// snoozed ones excluded. Sorted by urgency: the closest end date first.
export async function expiringRecurrences() {
  const today = todayIso();
  const snoozed = await snoozeMap();
  return (await getLive('recurrences'))
    .filter((rec) => needsRenewalReview(rec, today, RENEWAL_ADVANCE_DAYS))
    .filter((rec) => !snoozed[rec.id] || snoozed[rec.id] <= today)
    .sort((a, b) => a.end_date.localeCompare(b.end_date));
}

export async function snoozeRenewal(id, days = RENEWAL_SNOOZE_DAYS) {
  const today = todayIso();
  const map = await snoozeMap();
  // drop the entries that already expired, so the map stays small
  for (const [key, until] of Object.entries(map)) {
    if (until <= today) delete map[key];
  }
  map[id] = addDays(today, days);
  await setMeta(SNOOZE_KEY, map);
}
