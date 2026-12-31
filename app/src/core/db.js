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
import { reload } from './unsaved.js';

// The order is the push order. `categories` precedes `transactions` so a
// category created offline is pushed before the movements that reference it in
// the same sync batch, and `assets` precedes the operations and prices that
// point at it for the same reason.
export const TABLES = [
  'users', 'categories', 'assets', 'transactions', 'invoices', 'contracts',
  'investment_transactions', 'valuations', 'recurrences', 'targets',
];

const DB_NAME = APP_ID;
// v2 added the three investment stores, v3 the last two indexes below, v4 the
// targets. Purely additive, so upgrade() needs no branch: see the note above it.
const DB_VERSION = 4;

// An index leaves out the rows that lack one of its fields. The last two hold
// just the rows there is something to settle about, usually none, so looking for
// them costs the same however many years the budget has.
const BUDGET_INDEX = 'budget_id';
const PENDING_INDEX = 'pending';
const REFUSED_INDEX = 'refused';
const INDEXES = {
  [BUDGET_INDEX]: 'budget_id',
  [PENDING_INDEX]: ['budget_id', '_pending'],
  [REFUSED_INDEX]: ['budget_id', '_conflict'],
};

// All of one budget in either of those two: a list sorts after any mark.
const marksOf = (key) => IDBKeyRange.bound([key], [key, []]);

let dbPromise = null;
let contextPromise = null;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Ask right after the last request of a transaction, before awaiting anything:
// once it has ended nobody is told.
function finished(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

// Everything here runs on plain IndexedDB requests: awaiting anything else
// inside a versionchange transaction would let it commit underneath us.
//
// No branch on `oldVersion`, and none needed while every version only adds:
// this creates the stores and indexes that are missing and leaves the rest
// alone, so a fresh install and a v1 device both come out the same. A version
// that has to *change* an existing store is the one that will need the branch.
//
// A database that gains a store may already have been offered rows for it, by a
// server ahead of this app, and let them go by (see syncOnce). Forgetting which
// file each budget was last in step with makes the next sync a complete one,
// and that brings them.
function upgrade(db, tx, oldVersion) {
  const gainsStore = TABLES.some((table) => !db.objectStoreNames.contains(table));
  if (oldVersion && gainsStore) forgetGenerations(tx.objectStore('meta'));
  for (const table of TABLES) {
    const s = db.objectStoreNames.contains(table)
      ? tx.objectStore(table)   // existing store: createObjectStore would throw
      : db.createObjectStore(table, { keyPath: 'id' });
    for (const [name, fields] of Object.entries(INDEXES)) {
      if (!s.indexNames.contains(name)) s.createIndex(name, fields);
    }
  }
  if (!db.objectStoreNames.contains('meta')) {
    db.createObjectStore('meta', { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains('budgets')) {
    db.createObjectStore('budgets', { keyPath: 'key' });
  }
}

const GENERATION = 'generation';

function forgetGenerations(meta) {
  const keys = meta.getAllKeys();
  keys.onsuccess = () => {
    for (const key of keys.result) {
      if (key.startsWith('b:') && key.endsWith(`:${GENERATION}`)) meta.delete(key);
    }
  };
}

// A new version of the database waits until every page that has the old one open
// lets go of it. One left open in another tab never does: `tell` is called when
// that is what the app is waiting for. Not at once, because the installed app
// loads its pages again when it updates, and most are gone in a moment: one
// where somebody is typing stays until they have finished.
let tellBlocked = () => {};
export function whenBlocked(tell) { tellBlocked = tell; }

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    let patience;
    req.onblocked = () => { patience = setTimeout(() => tellBlocked(), 1000); };
    req.onupgradeneeded = (event) => {
      clearTimeout(patience);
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
  reload();
}

// Drops a budget and everything it owns from this device. The one that is open
// stays open, unless it is the one that goes.
export async function removeBudget(key) {
  const { db, key: open } = await context();
  const tx = db.transaction([...TABLES, 'meta', 'budgets'], 'readwrite');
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
  await finished(tx);
  const next = key === open ? (await listBudgets())[0]?.key : open;
  await requestToPromise(
    (await store('meta', 'readwrite')).put({ key: 'active_budget', value: next ?? null }),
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

// Every function below that decides something from the stored row reads and
// writes it in one transaction. A form can save at any moment, including
// between two steps of a sync: IndexedDB runs overlapping writes one after the
// other, and that is the only thing keeping one from undoing the other.

// The time of an edit, always later than that of the version it replaces.
//
// Last-write-wins compares these across devices, and their clocks disagree. An
// edit made on a phone ten minutes behind would carry an older time than the
// entry it corrects, and lose to it. Being later than the version being edited
// is what "later" has to mean, whatever the clock says.
function stampAfter(previous) {
  const now = nowIso();
  if (!previous || now > previous) return now;
  const time = Date.parse(previous);
  if (Number.isNaN(time)) return now;
  const next = new Date(time + 1).toISOString();
  // Compared as text, here and on the server: "10:00:00Z", which is how Python
  // writes a whole second, sorts after "10:00:00.001Z".
  return next > previous ? next : new Date(time + 1000).toISOString();
}

async function writableContext() {
  const ctx = await context();
  if (!ctx.key) throw new Error(t('error.noActiveBudget'));
  // Structural guard: a read-only device must never accumulate work the
  // server will refuse, whatever a view forgot to disable.
  if (ctx.budget.role !== 'editor') throw new Error(t('error.readOnlyBudget'));
  return ctx;
}

// Local write: marks the row pending until the server acknowledges it. The
// caller's updated_at is replaced, because only the stored row says what the
// new one has to be later than.
export async function putLocal(table, row) {
  const { key } = await writableContext();
  const s = await store(table, 'readwrite');
  const previous = await requestToPromise(s.get(row.id));
  const flagged = {
    ...row,
    updated_at: stampAfter(previous?.updated_at),
    budget_id: key,
    _pending: 1,
  };
  delete flagged._conflict;
  await requestToPromise(s.put(flagged));
  return flagged;
}

// The time of a row nobody typed: older than any edit there can be.
export const GENERATED_AT = '1970-01-01T00:00:00.000Z';

// Adds a row the app worked out by itself, unless there is one already. Every
// device works out the same row, some of them weeks late, and by then somebody
// may have corrected or deleted it. Stamped with the moment it was generated,
// the late copy would be the newest version and win; stamped like this, it
// loses to anything a person did.
// Returns whether the row was added.
export async function putGenerated(table, row) {
  const { key } = await writableContext();
  const s = await store(table, 'readwrite');
  if (await requestToPromise(s.get(row.id))) return false;
  await requestToPromise(s.put({
    ...row, updated_at: GENERATED_AT, budget_id: key, _pending: 1,
  }));
  return true;
}

// Adds many rows at once: all of them, or none if there is no room left. One that
// got here some other way in the meantime, from another device, stays as it is;
// one that was deleted comes back, later than the deletion.
// Returns the ids of those added.
export async function addRows(table, rows) {
  const { db, key } = await writableContext();
  const tx = db.transaction(table, 'readwrite');
  const s = tx.objectStore(table);
  const before = await Promise.all(rows.map((row) => requestToPromise(s.get(row.id))));
  const added = rows.filter((row, i) => {
    if (before[i] && !before[i].deleted) return false;
    s.put({
      ...row, updated_at: stampAfter(before[i]?.updated_at), budget_id: key, _pending: 1,
    });
    return true;
  });
  await finished(tx);
  return added.map((row) => row.id);
}

// Deletes those that are still there, in one go as well. Returns how many.
export async function deleteRows(table, ids, device_id) {
  const { db, key } = await writableContext();
  const tx = db.transaction(table, 'readwrite');
  const s = tx.objectStore(table);
  const before = await Promise.all(ids.map((id) => requestToPromise(s.get(id))));
  const live = before.filter((row) => row && row.budget_id === key && !row.deleted);
  for (const row of live) {
    const gone = {
      ...row, deleted: 1, device_id, updated_at: stampAfter(row.updated_at), _pending: 1,
    };
    delete gone._conflict;
    s.put(gone);
  }
  await finished(tx);
  return live.length;
}

// How many rows are written in one transaction. One for each row makes a first
// download take seconds; one for all of them would keep a form that is being
// saved waiting until the last.
const BATCH = 500;

// Runs `write(batch, tx, tables)` over `entries`, each of which names its `table`.
// Every batch looks at the stored rows again, in its own transaction, because a
// form may have saved one since the last.
async function inBatches(entries, write) {
  const { db } = await context();
  for (let from = 0; from < entries.length; from += BATCH) {
    const batch = entries.slice(from, from + BATCH);
    const tables = [...new Set(batch.map((entry) => entry.table))];
    const tx = db.transaction(tables, 'readwrite');
    await write(batch, tx, tables);
    await finished(tx);
  }
}

// Stores versions received from the server, `[{ table, row }]`, except where
// this device holds something a person still has to see through: an edit newer
// than the version, not sent yet, or one that the server refused and that is
// waiting for an answer. A generated row it refused is neither: nobody typed it.
//
// Returns how many were stored, and the lowest number among those let by for an
// unsent edit. Those must stay within reach of the cursor, or the version is
// lost for good. A refusal does not hold it back: it can stay that way for days,
// and discarding the entry fetches everything again anyway.
export async function mergeRemote(changes) {
  const { key } = await context();
  let stored = 0;
  let firstLetBy = Infinity;
  await inBatches(changes, async (batch, tx, tables) => {
    const unsettled = new Map((await Promise.all(
      [PENDING_INDEX, REFUSED_INDEX].map((index) => marked(tx, tables, index, key)),
    )).flat().map(({ table, row }) => [`${table}/${row.id}`, row]));
    for (const { table, row } of batch) {
      const local = unsettled.get(`${table}/${row.id}`);
      if (local?._conflict && local.updated_at !== GENERATED_AT) continue;
      if (local?._pending && local.updated_at > row.updated_at) {
        firstLetBy = Math.min(firstLetBy, row.server_seq);
        continue;
      }
      const clean = { ...row, budget_id: key };
      delete clean._pending;
      delete clean._conflict;
      tx.objectStore(table).put(clean);
      stored += 1;
    }
  });
  return { stored, firstLetBy };
}

// The server's answers, `[{ table, id, version, refused }]`, where `refused` is
// the reason if there is one. Each is about one version of a row, named by its
// updated_at. If the row has been edited since that version was sent, the answer
// is about something else and the edit stays pending.
export async function settlePending(answers) {
  await inBatches(answers, async (batch, tx) => {
    const rows = await Promise.all(batch.map(({ table, id }) => (
      requestToPromise(tx.objectStore(table).get(id)))));
    batch.forEach(({ table, version, refused }, i) => {
      const row = rows[i];
      if (!row || !row._pending || row.updated_at !== version) return;
      delete row._pending;
      if (refused) row._conflict = refused;
      tx.objectStore(table).put(row);
    });
  });
}

// Gives up on a refused version. What the server holds under that id, if
// anything, went past this device's cursor long ago, so the cursor goes back
// to the start and the next sync brings everything again.
export async function discardConflict(table, id) {
  const { db, key } = await context();
  const tx = db.transaction([table, 'meta'], 'readwrite');
  const row = await requestToPromise(tx.objectStore(table).get(id));
  if (!row || row.budget_id !== key || !row._conflict) return;
  tx.objectStore(table).delete(id);
  await requestToPromise(
    tx.objectStore('meta').put({ key: `b:${key}:last_seq`, value: 0 }),
  );
}

// Which file on the server this replica was last in step with, or '' when that
// is not known: never told, or told as a read-only device that has become an
// editor since, and may hold entries it was not allowed to send.
export async function knownGeneration() {
  const { budget } = await context();
  const known = await getMeta(GENERATION);
  return known && known.role === budget.role ? known.id : '';
}

// The file on the server is not the one this replica was in step with: it was
// put back from a backup, or it is a new one. `changes` is all of it.
//
// What this device has that is missing there, or newer than there, is marked to
// be sent, or it would stay on this device only, looking synced. Everything is
// kept with its own time, so whichever version of an entry is the latest wins
// on the server too, deletions included. A refused entry goes on waiting for its
// answer.
//
// The cursor goes back to the start in the same step: if the app is closed
// before the reply is stored, the next sync asks for everything again.
// Returns how many entries there are to send.
export async function meetGeneration(id, changes) {
  const { db, key, budget } = await context();
  const there = new Map(changes.map(
    ({ table, row }) => [`${table}/${row.id}`, row]));

  const tx = db.transaction([...TABLES, 'meta'], 'readwrite');
  let toSend = 0;
  if (budget.role === 'editor') {
    for (const table of TABLES) {
      const s = tx.objectStore(table);
      const rows = await requestToPromise(
        s.index(BUDGET_INDEX).getAll(IDBKeyRange.only(key)));
      for (const row of rows) {
        if (row._pending || row._conflict) continue;
        const stored = there.get(`${table}/${row.id}`);
        if (stored && row.updated_at <= stored.updated_at) continue;
        toSend += 1;
        s.put({ ...row, _pending: 1 });
      }
    }
  }
  const meta = tx.objectStore('meta');
  meta.put({ key: `b:${key}:${GENERATION}`, value: { id, role: budget.role } });
  await requestToPromise(meta.put({ key: `b:${key}:last_seq`, value: 0 }));
  return toSend;
}

// Moves the sync cursor, unless it moved since the sync began: a discard puts
// it back to the start, and the reply on its way must not undo that.
export async function advanceCursor(from, to) {
  const { key } = await context();
  const s = await store('meta', 'readwrite');
  const id = `b:${key}:last_seq`;
  const current = (await requestToPromise(s.get(id)))?.value ?? 0;
  if (current === from) await requestToPromise(s.put({ key: id, value: to }));
}

// The rows of these tables that are in one of the two indexes of what is not
// settled, as `[{ table, row }]` and in the order of the tables.
async function marked(tx, tables, index, key) {
  const found = await Promise.all(tables.map(async (table) => (
    (await requestToPromise(tx.objectStore(table).index(index).getAll(marksOf(key))))
      .map((row) => ({ table, row })))));
  return found.flat();
}

async function allMarked(index) {
  const { db, key } = await context();
  return key ? marked(db.transaction(TABLES), TABLES, index, key) : [];
}

export async function pendingChanges() {
  return (await allMarked(PENDING_INDEX)).map(({ table, row }) => {
    const clean = { ...row };
    delete clean._pending;
    delete clean._conflict;
    delete clean.budget_id;
    delete clean.server_seq;
    return { table, row: clean };
  });
}

// Entries the server refused, until somebody has seen to them.
export const conflictRows = () => allMarked(REFUSED_INDEX);

async function countMarked(index, key) {
  const { db } = await context();
  const tx = db.transaction(TABLES);
  const counts = await Promise.all(TABLES.map((table) => (
    requestToPromise(tx.objectStore(table).index(index).count(marksOf(key))))));
  return counts.reduce((sum, count) => sum + count, 0);
}

// What this device still has to settle with the server: entries not sent yet,
// and entries it refused.
export async function unsettledCounts() {
  const { key } = await context();
  if (!key) return { pending: 0, refused: 0 };
  const [pending, refused] = await Promise.all(
    [PENDING_INDEX, REFUSED_INDEX].map((index) => countMarked(index, key)));
  return { pending, refused };
}

// Pending rows of a budget that is not the active one, for the switcher.
export const pendingCountFor = (key) => countMarked(PENDING_INDEX, key);

// --- meta ---------------------------------------------------------------
// Scoped to the active budget by default: last_seq, the recurrence
// materialisation memos and the renewal snooze all describe one budget.

/** @param {any} [fallback] What to answer where nothing was ever set. */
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
