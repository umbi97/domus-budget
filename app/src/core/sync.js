// Background synchronisation with the server holding the active budget.
// Push pending local changes, pull everything newer than last_seq,
// resolve acknowledgements. Runs on load, on reconnect, periodically
// and (debounced) after every local write.
//
// The budget's server may not be the one this app was installed from, so
// the request is absolute and carries the budget's bearer token. The token
// decides which budget it reaches and whether it may write.

import {
  TABLES, pendingChanges, unsettledCounts, mergeRemote, settlePending,
  getMeta, setMeta, advanceCursor, knownGeneration, meetGeneration, deviceId,
  activeBudget, updateBudget,
} from './db.js';
import { debounce } from './util.js';

// What this app knows, for the server to answer in a way it understands and to
// make up for what it does not: 2 files entries by the id of their category, 3
// can divide an amount into parts that are not equal. The server answers with
// how its rows are written, which is 2 since they have ids. One from before
// version 1.2 says nothing about it, and that is 1. See server/sync.py.
const FORMAT = 3;

export const syncEvents = new EventTarget();

let inFlight = null;
let askedAgain = false;
let lastState = 'idle';
let loopTimer = null;

function emitState(state) {
  lastState = state;
  unsettledCounts().then(({ pending, refused }) => {
    // Read from the rows rather than from this sync's reply: a refused entry
    // is not sent again, so the reply says nothing about it from the second
    // sync on, and it still exists on this device only.
    const settled = state === 'synced' || state === 'read_only';
    syncEvents.dispatchEvent(new CustomEvent('state', {
      detail: { state: settled && refused ? 'conflict' : state, pending, refused },
    }));
  });
}

function emitData() {
  syncEvents.dispatchEvent(new Event('data'));
}

// One sync at a time. Asking during a sync gets another one afterwards: the
// running one has already collected what it sends, so whatever prompted the
// request is not in it.
export function syncNow() {
  if (inFlight) {
    askedAgain = true;
    return inFlight;
  }
  inFlight = syncUntilQuiet().finally(() => { inFlight = null; });
  return inFlight;
}

async function syncUntilQuiet() {
  let reached;
  do {
    askedAgain = false;
    reached = await syncOnce();
    // Not after a failure: the loop below comes back to it, at its own pace.
  } while (reached && askedAgain);
}

// Resolves to whether the server took the request.
async function syncOnce() {
  const budget = await activeBudget();
  if (!budget) return false;
  // No code yet, or the code was revoked: both are settled situations, not
  // failures to retry against. The user resolves them from the switcher.
  if (!budget.token || budget.revoked) {
    emitState(budget.token ? 'revoked' : 'code_required');
    return false;
  }

  emitState('syncing');
  try {
    const changes = await pendingChanges();
    let cursor = await getMeta('last_seq', 0);
    const payload = {
      device_id: await deviceId(),
      last_seq: cursor,
      generation: await knownGeneration(),
      format: FORMAT,
      changes,
    };
    const response = await fetch(new URL('/api/sync', budget.base_url), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${budget.token}`,
      },
      body: JSON.stringify(payload),
    });
    if (response.status === 401) {
      await updateBudget(budget.key, { revoked: true });
      stopSyncLoop();
      emitState('revoked');
      return false;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();

    const sentVersion = new Map(
      changes.map(({ table, row }) => [`${table}/${row.id}`, row.updated_at]),
    );
    const answers = [];
    let hadConflict = false;
    let readOnly = false;
    for (const r of result.results || []) {
      const version = sentVersion.get(`${r.table}/${r.id}`);
      if (r.status === 'applied' || r.status === 'stale') {
        // 'stale' means another device's version won. It is among the changes
        // below, so this device ends up showing it.
        answers.push({ table: r.table, id: r.id, version });
      } else if (r.reason === 'read_only') {
        // Not a conflict: the row is fine, this device just may not push it.
        // Leaving it pending keeps it intact if the role is widened later.
        readOnly = true;
      } else if (r.status === 'rejected') {
        hadConflict = true;
        answers.push({
          table: r.table, id: r.id, version, refused: r.reason || 'rejected',
        });
      }
    }
    await settlePending(answers);

    // Not the file this device was in step with: the reply is all of it. Before
    // storing any, find what only this device has. (A server from before 1.0
    // says nothing about generations.)
    if (result.generation && result.generation !== payload.generation) {
      if (await meetGeneration(result.generation, result.changes)) {
        askedAgain = true;
      }
      cursor = 0;
    }

    // The rows on this device are as a server wrote them that has been updated
    // since, without the ids it gives them now. They are all needed once more:
    // unless this reply is already all of them, the next one will be.
    const format = Math.min(result.format ?? 1, FORMAT);
    if (format !== await getMeta('format', 1)) {
      if (cursor > 0) {
        await setMeta('last_seq', 0);
        askedAgain = true;
      }
      await setMeta('format', format);
    }

    // A table this app does not know comes from a server newer than it. There is
    // nowhere to put those rows until the app is updated, and then everything is
    // asked for again: see upgrade in db.js. Stopping here would keep out all the
    // rest as well.
    const { stored, firstLetBy } = await mergeRemote(
      (result.changes || []).filter(({ table }) => TABLES.includes(table)));
    await advanceCursor(cursor, Math.min(result.new_seq, firstLetBy - 1));

    if (stored > 0 || hadConflict) emitData();
    emitState(readOnly ? 'read_only' : 'synced');
    return true;
  } catch (err) {
    emitState(navigator.onLine === false ? 'offline' : 'unreachable');
    return false;
  }
}

// Call after every local write.
export const requestSync = debounce(syncNow, 800);

// Keeps syncing from here on. The first sync is the caller's: see catchUp in
// recurring.js.
export function startSyncLoop() {
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', () => emitState('offline'));
  // A phone stops the ticks below while the app is out of sight, and whoever
  // opens it again is looking at the figures now. A request cut off by leaving
  // may still be waiting to fail: this one goes after it.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) Promise.resolve(inFlight).then(syncNow);
  });
  loopTimer = setInterval(() => {
    // A tick has nothing new to send: no reason to queue behind a slow sync.
    if (!inFlight) syncNow();
  }, 30000);
}

export function stopSyncLoop() {
  if (loopTimer !== null) clearInterval(loopTimer);
  loopTimer = null;
}
