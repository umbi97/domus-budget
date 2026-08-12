// IndexedDB replica layer. Every device holds the complete dataset of every
// budget it is connected to, and works fully offline. Rows carry three
// local-only fields that never reach the server: budget_id (which budget
// they belong to), _pending (not yet acknowledged) and _conflict (rejected).
//
// One device can be connected to several budgets, possibly on different
// servers. They share one database, partitioned here: every read is scoped
// to the active budget, so no view above this file knows budgets exist.
// The partition key is local (`key`), not the server's budget id — the id
// is unknown until the first pairing, and re-stamping thousands of rows on
// a network reply is not a thing worth debugging.

import { uuid, nowIso } from './util.js';
import { APP_ID } from './config.js';
import { t } from './i18n.js';

// The order is the push order. `categories` precedes `transactions` so a
// category created offline is pushed before the movements that reference it in
// the same sync batch, and `assets` precedes the operations and prices that
// point at it for the same reason.
export const TABLES = [
  'users', 'categories', 'assets', 'transactions', 'invoices', 'contracts',
  'investment_transactions', 'valuations', 'recurrences',
];

const DB_NAME = APP_ID;
// v2 added the three investment stores. Purely additive, so upgrade() needs no
// branch: see the note above it.
const DB_VERSION = 2;
const BUDGET_INDEX = 'budget_id';

let dbPromise = null;
let contextPromise = null;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Everything here runs on plain IndexedDB requests: awaiting anything else
// inside a versionchange transaction would let it commit underneath us.
//
// No branch on `oldVersion`, and none needed while every version only adds:
// this creates the stores and indexes that are missing and leaves the rest
// alone, so a fresh install and a v1 device both come out at v2. A version
// that has to *change* an existing store is the one that will need the branch.
function upgrade(db, tx, oldVersion) {
  for (const table of TABLES) {
    const s = db.objectStoreNames.contains(table)
      ? tx.objectStore(table)   // existing store: createObjectStore would throw
      : db.createObjectStore(table, { keyPath: 'id' });
    if (!s.indexNames.contains(BUDGET_INDEX)) {
      s.createIndex(BUDGET_INDEX, BUDGET_INDEX);
    }
  }
  if (!db.objectStoreNames.contains('meta')) {
    db.createObjectStore('meta', { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains('budgets')) {
    db.createObjectStore('budgets', { keyPath: 'key' });
  }
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      upgrade(req.result, req.transaction, event.oldVersion);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      // Another tab still running the previous version holds the old
      // schema open: reload once rather than leave a blank screen.
      if (req.error && req.error.name === 'VersionError'
          && !sessionStorage.getItem('db-version-reload')) {
        sessionStorage.setItem('db-version-reload', '1');
        location.reload();
      }
      reject(req.error);
    };
  });
  return dbPromise;
}

// Resolved once per page load: switching budgets reloads the page, so the
// active budget never changes underneath a running view.
function context() {
  if (contextPromise) return contextPromise;
  contextPromise = (async () => {
    const db = await openDb();
    const budgets = await requestToPromise(
      db.transaction('budgets').objectStore('budgets').getAll(),
    );
    const activeRow = await requestToPromise(
      db.transaction('meta').objectStore('meta').get('active_budget'),
    );
    const budget = budgets.find((b) => b.key === activeRow?.value)
      || budgets[0] || null;
    return { db, budget, key: budget ? budget.key : null };
  })();
  return contextPromise;
}

async function store(name, mode = 'readonly') {
  const { db } = await context();
  return db.transaction(name, mode).objectStore(name);
}

// --- budget registry ----------------------------------------------------

export async function activeBudget() {
  return (await context()).budget;
}

export async function canEdit() {
  const budget = await activeBudget();
  return !!budget && budget.role === 'editor';
}

export async function listBudgets() {
  return requestToPromise((await store('budgets')).getAll());
}

// Pairing result -> local budget. The same budget reached at a second
// address (home IP and Tailscale name) updates its entry instead of
// creating a duplicate replica; `remote_uid` is unique across servers.
export async function addBudget({ remote_uid, remote_id, name, base_url,
  token, role }) {
  const existing = (await listBudgets()).find(
    (b) => remote_uid && b.remote_uid === remote_uid,
  );
  const budget = {
    key: existing ? existing.key : uuid(),
    added_at: existing ? existing.added_at : new Date().toISOString(),
    remote_uid, remote_id, name, base_url, token, role,
  };
  await requestToPromise((await store('budgets', 'readwrite')).put(budget));
  return budget;
}

export async function updateBudget(key, patch) {
  const s = await store('budgets', 'readwrite');
  const budget = await requestToPromise(s.get(key));
  if (!budget) return null;
  const merged = { ...budget, ...patch };
  await requestToPromise(s.put(merged));
  const ctx = await context();
  if (ctx.key === key) ctx.budget = merged;
  return merged;
}

export async function setActiveBudget(key) {
  await requestToPromise(
    (await store('meta', 'readwrite')).put({ key: 'active_budget', value: key }),
  );
  // A reload is the whole teardown: caches, in-memory view state, sync
  // timers and any request still in flight for the previous budget.
  location.reload();
}

// Drops a budget and everything it owns from this device.
export async function removeBudget(key) {
  const { db } = await context();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([...TABLES, 'meta', 'budgets'], 'readwrite');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    for (const table of TABLES) {
      const cursor = tx.objectStore(table).index(BUDGET_INDEX)
        .openCursor(IDBKeyRange.only(key));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        c.delete();
        c.continue();
      };
    }
    const meta = tx.objectStore('meta');
    const prefix = `b:${key}:`;
    const keys = meta.getAllKeys();
    keys.onsuccess = () => {
      for (const k of keys.result) if (k.startsWith(prefix)) meta.delete(k);
    };
    tx.objectStore('budgets').delete(key);
  });
  const remaining = await listBudgets();
  await requestToPromise(
    (await store('meta', 'readwrite')).put({
      key: 'active_budget', value: remaining[0] ? remaining[0].key : null,
    }),
  );
}

// --- rows ---------------------------------------------------------------

// The envelope every synced row carries, for a new record or an edit of one.
// An edit keeps the id and the creation time and moves only updated_at, which
// is the field last-write-wins compares — so saving an edit and saving a new
// record are the same upsert, and there is no separate update path anywhere.
export function rowMeta(existing) {
  return {
    id: existing ? existing.id : uuid(),
    created_at: existing ? existing.created_at : nowIso(),
    updated_at: nowIso(),
    deleted: 0,
  };
}

export async function getAll(table) {
  const { key } = await context();
  if (!key) return [];
  return requestToPromise(
    (await store(table)).index(BUDGET_INDEX).getAll(IDBKeyRange.only(key)),
  );
}

// Non-deleted rows only — what the UI should normally display.
export async function getLive(table) {
  return (await getAll(table)).filter((row) => !row.deleted);
}

export async function getById(table, id) {
  const { key } = await context();
  const row = await requestToPromise((await store(table)).get(id));
  // A row of another budget must read as absent, not as an existing record:
  // recurring.js treats a hit as "this occurrence already exists".
  return row && row.budget_id === key ? row : undefined;
}

// Local write: marks the row pending until the server acknowledges it.
export async function putLocal(table, row) {
  const { key, budget } = await context();
  if (!key) throw new Error(t('error.noActiveBudget'));
  // Structural guard: a read-only device must never accumulate work the
  // server will refuse, whatever a view forgot to disable.
  if (budget.role !== 'editor') throw new Error(t('error.readOnlyBudget'));
  const flagged = { ...row, budget_id: key, _pending: 1 };
  delete flagged._conflict;
  await requestToPromise((await store(table, 'readwrite')).put(flagged));
  return flagged;
}

export async function putRemote(table, row) {
  const { key } = await context();
  const clean = { ...row, budget_id: key };
  delete clean._pending;
  delete clean._conflict;
  await requestToPromise((await store(table, 'readwrite')).put(clean));
}

export async function markConflict(table, id, reason) {
  const s = await store(table, 'readwrite');
  const row = await requestToPromise(s.get(id));
  if (!row) return;
  delete row._pending;
  row._conflict = reason;
  await requestToPromise(s.put(row));
}

export async function clearPending(table, id) {
  const s = await store(table, 'readwrite');
  const row = await requestToPromise(s.get(id));
  if (!row || !row._pending) return;
  delete row._pending;
  await requestToPromise(s.put(row));
}

export async function pendingChanges() {
  const changes = [];
  for (const table of TABLES) {
    for (const row of await getAll(table)) {
      if (row._pending) {
        const clean = { ...row };
        delete clean._pending;
        delete clean._conflict;
        delete clean.budget_id;
        delete clean.server_seq;
        changes.push({ table, row: clean });
      }
    }
  }
  return changes;
}

export async function pendingCount() {
  return (await pendingChanges()).length;
}

// Pending rows of a budget that is not the active one, for the switcher.
export async function pendingCountFor(key) {
  const { db } = await context();
  let count = 0;
  for (const table of TABLES) {
    const rows = await requestToPromise(
      db.transaction(table).objectStore(table).index(BUDGET_INDEX)
        .getAll(IDBKeyRange.only(key)),
    );
    count += rows.filter((row) => row._pending).length;
  }
  return count;
}

export async function conflictRows() {
  const out = [];
  for (const table of TABLES) {
    for (const row of await getAll(table)) {
      if (row._conflict) out.push({ table, row });
    }
  }
  return out;
}

// --- meta ---------------------------------------------------------------
// Scoped to the active budget by default: last_seq, the recurrence
// materialisation memos and the renewal snooze all describe one budget.

export async function getMeta(key, fallback = null) {
  const ctx = await context();
  if (!ctx.key) return fallback;
  const row = await requestToPromise(
    (await store('meta')).get(`b:${ctx.key}:${key}`),
  );
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  const ctx = await context();
  if (!ctx.key) return;
  await requestToPromise(
    (await store('meta', 'readwrite')).put({
      key: `b:${ctx.key}:${key}`, value,
    }),
  );
}

export async function getGlobalMeta(key, fallback = null) {
  const row = await requestToPromise((await store('meta')).get(key));
  return row ? row.value : fallback;
}

export async function setGlobalMeta(key, value) {
  await requestToPromise(
    (await store('meta', 'readwrite')).put({ key, value }),
  );
}

// Identifies the device across every budget: it is the last-write-wins
// tiebreaker, not a credential.
export async function deviceId() {
  let id = await getGlobalMeta('device_id');
  if (!id) {
    id = uuid();
    await setGlobalMeta('device_id', id);
  }
  return id;
}
