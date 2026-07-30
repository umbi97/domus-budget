// Background synchronisation with the server holding the active budget.
// Push pending local changes, pull everything newer than last_seq,
// resolve acknowledgements. Runs on load, on reconnect, periodically
// and (debounced) after every local write.
//
// The budget's server may not be the one this app was installed from, so
// the request is absolute and carries the budget's bearer token. The token
// decides which budget it reaches and whether it may write.

import {
  pendingChanges, pendingCount, putRemote, clearPending, markConflict,
  getById, getMeta, setMeta, deviceId, activeBudget, updateBudget,
} from './db.js';
import { debounce } from './util.js';

export const syncEvents = new EventTarget();

let syncing = false;
let lastState = 'idle';
let loopTimer = null;

function emitState(state) {
  lastState = state;
  pendingCount().then((count) => {
    syncEvents.dispatchEvent(
      new CustomEvent('state', { detail: { state, pending: count } }),
    );
  });
}

function emitData() {
  syncEvents.dispatchEvent(new Event('data'));
}

export function currentState() {
  return lastState;
}

export async function syncNow() {
  if (syncing) return;
  const budget = await activeBudget();
  if (!budget) return;
  // No code yet, or the code was revoked: both are settled situations, not
  // failures to retry against. The user resolves them from the switcher.
  if (!budget.token) return emitState('code_required');
  if (budget.revoked) return emitState('revoked');

  syncing = true;
  emitState('syncing');
  try {
    const changes = await pendingChanges();
    const payload = {
      device_id: await deviceId(),
      last_seq: await getMeta('last_seq', 0),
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
      return emitState('revoked');
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();

    let hadConflict = false;
    let readOnly = false;
    for (const r of result.results || []) {
      if (r.status === 'applied' || r.status === 'stale') {
        await clearPending(r.table, r.id);
      } else if (r.reason === 'read_only') {
        // Not a conflict: the row is fine, this device just may not push it.
        // Leaving it pending keeps it intact if the role is widened later.
        readOnly = true;
      } else if (r.status === 'rejected') {
        hadConflict = true;
        await markConflict(r.table, r.id, r.reason || 'rejected');
      }
    }

    let applied = 0;
    // Rows skipped below must stay pullable: the cursor may not advance past
    // the oldest of them, or the server version is lost for good.
    let minSkippedSeq = Infinity;
    for (const change of result.changes || []) {
      const local = await getById(change.table, change.row.id);
      // Never clobber a newer local edit that is still waiting to be sent.
      if (local && local._pending && local.updated_at > change.row.updated_at) {
        minSkippedSeq = Math.min(minSkippedSeq, change.row.server_seq);
        continue;
      }
      await putRemote(change.table, change.row);
      applied += 1;
    }
    await setMeta('last_seq', Math.min(result.new_seq, minSkippedSeq - 1));

    if (applied > 0 || hadConflict) emitData();
    if (hadConflict) emitState('conflict');
    else emitState(readOnly ? 'read_only' : 'synced');
  } catch (err) {
    emitState(navigator.onLine === false ? 'offline' : 'unreachable');
  } finally {
    syncing = false;
  }
}

// Call after every local write.
export const requestSync = debounce(syncNow, 800);

export function startSyncLoop() {
  syncNow();
  window.addEventListener('online', syncNow);
  window.addEventListener('offline', () => emitState('offline'));
  loopTimer = setInterval(syncNow, 30000);
}

export function stopSyncLoop() {
  if (loopTimer !== null) clearInterval(loopTimer);
  loopTimer = null;
}
