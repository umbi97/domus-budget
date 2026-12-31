// What a sync may and may not do to an entry.
//
// The rule under test is always the same one: nothing a person typed on this
// device disappears without the server having it, and two devices that have
// both synced show the same figures. Each test here is a way that used to fail.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newServer, newDevice, setClock, settle } from './household.mjs';

const { nowIso } = await import('../../app/src/core/util.js');

function expense(id, cents, over = {}) {
  return {
    id, date: '2026-12-01', amount_cents: cents, direction: 'expense',
    subject: 'Shop', description: '', category: 'Food', subcategory: 'Groceries',
    shares: [{ user_id: 'u1', share_cents: cents }],
    created_at: nowIso(), updated_at: nowIso(), deleted: 0, device_id: 'd',
    ...over,
  };
}

// Reads the way a screen does, writes the way a form does.
const amount = async (device, id) => (
  (await device.db.getById('transactions', id))?.amount_cents);
const save = (device, id, cents, over) => (
  device.db.putLocal('transactions', expense(id, cents, over)));

// --- an edit made while a sync is running ---------------------------------

test('an edit saved while its previous version is being sent is not lost', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  server.onRequest = async () => {
    server.onRequest = null;
    setClock('2026-12-01T10:00:02Z');
    await save(phone, 't1', 2500);
  };
  await phone.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(await amount(phone, 't1'), 2500);
  assert.equal(server.row('transactions', 't1').amount_cents, 2500);
});

test('two edits within the same millisecond are still two versions', async () => {
  // The clock does not move here: what tells the versions apart cannot be time
  // alone, or the reply to the first would settle the second.
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  server.onRequest = async () => {
    server.onRequest = null;
    await save(phone, 't1', 2500);
  };
  await phone.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1').amount_cents, 2500);
});

test('an edit saved while its previous version is being refused stays pending', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  server.refuse = (row) => (row.amount_cents === 1000 ? 'invalid amount' : null);
  server.onRequest = async () => {
    server.onRequest = null;
    setClock('2026-12-01T10:00:02Z');
    await save(phone, 't1', 2500);
  };
  await phone.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1')?.amount_cents, 2500);
  assert.deepEqual(await phone.db.conflictRows(), []);
});

test('a sync asked for during a sync happens afterwards', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.onRequest = async () => {
    server.onRequest = null;
    await save(phone, 't1', 1000);
    phone.sync.syncNow(); // what requestSync does once its delay is up
  };
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1')?.amount_cents, 1000);
});

test('a sync that fails does not retry in a tight loop', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.online = false;
  server.onRequest = async () => {
    if (server.requests.length < 5) phone.sync.syncNow();
  };
  await phone.sync.syncNow();
  assert.equal(server.requests.length, 1);
});

// --- clocks that disagree -------------------------------------------------

test('correcting an entry works from a phone whose clock is behind', async () => {
  const server = newServer();
  const ahead = await newDevice(server, 'ahead');
  const behind = await newDevice(server, 'behind');
  setClock('2026-12-01T10:00:00Z');
  await save(ahead, 't1', 1000);
  await ahead.sync.syncNow();
  await behind.sync.syncNow();

  // Later in reality, ten minutes earlier by this phone's clock.
  setClock('2026-12-01T09:50:00Z');
  await save(behind, 't1', 2500);
  await behind.sync.syncNow();
  await ahead.sync.syncNow();

  assert.equal(server.row('transactions', 't1').amount_cents, 2500);
  assert.equal(await amount(ahead, 't1'), 2500);
});

test('an edit is stamped after the version it replaces, in any spelling', async () => {
  setClock('2026-12-01T09:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  // Python writes microseconds, or no fraction at all when it is zero.
  for (const stamp of ['2026-12-01T10:00:00Z', '2026-12-01T10:00:00.123456Z',
    '2026-12-01T10:00:00.999Z']) {
    server.store('transactions', expense('t1', 1000, { updated_at: stamp }));
    await phone.sync.syncNow();
    const saved = await save(phone, 't1', 2500);
    assert.ok(saved.updated_at > stamp, `${saved.updated_at} > ${stamp}`);
    await phone.sync.syncNow();
  }
});

test('a phone whose edit lost shows the version that won', async () => {
  const server = newServer();
  const one = await newDevice(server, 'one');
  const two = await newDevice(server, 'two');
  setClock('2026-12-01T10:00:00Z');
  await save(one, 't1', 1000);
  await one.sync.syncNow();
  await two.sync.syncNow();

  // Both edit without having seen the other's change.
  setClock('2026-12-01T12:00:00Z');
  await save(one, 't1', 3000);
  await one.sync.syncNow();
  setClock('2026-12-01T11:00:00Z');
  await save(two, 't1', 2000);
  await two.sync.syncNow();
  await two.sync.syncNow();

  assert.equal(await amount(one, 't1'), 3000);
  assert.equal(await amount(two, 't1'), 3000);
});

// --- entries the server refuses -------------------------------------------

async function withRefusedEntry() {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  await phone.sync.syncNow();
  setClock('2026-12-01T11:00:00Z');
  server.refuse = (row) => (row.amount_cents === 666 ? 'invalid amount_cents' : null);
  await save(phone, 't1', 666);
  await phone.sync.syncNow();
  return { server, phone };
}

test('a refused entry stays reported on every later sync', async () => {
  const { phone } = await withRefusedEntry();
  assert.equal((await phone.state()).state, 'conflict');
  await phone.sync.syncNow();
  const later = await phone.state();
  assert.equal(later.state, 'conflict');
  assert.equal(later.refused, 1);
  const [{ table, row }] = await phone.db.conflictRows();
  assert.deepEqual([table, row.id, row._conflict],
    ['transactions', 't1', 'invalid amount_cents']);
});

test('a refused entry is still reported after closing the app', async () => {
  const { phone } = await withRefusedEntry();
  await phone.reopen();
  await phone.sync.syncNow();
  assert.equal((await phone.state()).state, 'conflict');
});

test('a refused entry is not replaced while nobody has looked at it', async () => {
  const { server, phone } = await withRefusedEntry();
  server.store('transactions', expense('t1', 4000,
    { updated_at: '2026-12-01T12:00:00.000Z' }));
  await phone.sync.syncNow();
  assert.equal(await amount(phone, 't1'), 666);
  // And it does not hold up everything after it.
  assert.equal(await phone.db.getMeta('last_seq'), 2);
});

test('correcting a refused entry sends it and clears the warning', async () => {
  const { server, phone } = await withRefusedEntry();
  await save(phone, 't1', 700);
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1').amount_cents, 700);
  assert.equal((await phone.state()).state, 'synced');
});

test('discarding a refused edit brings the server’s version back', async () => {
  const { phone } = await withRefusedEntry();
  await phone.db.discardConflict('transactions', 't1');
  await phone.sync.syncNow();
  assert.equal(await amount(phone, 't1'), 1000);
  assert.equal((await phone.state()).state, 'synced');
});

test('discarding during a sync still brings the server’s version back', async () => {
  // The reply on its way would otherwise move the cursor past the row again.
  const { server, phone } = await withRefusedEntry();
  server.onRequest = async () => {
    server.onRequest = null;
    await phone.db.discardConflict('transactions', 't1');
  };
  await phone.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(await amount(phone, 't1'), 1000);
});

test('discarding a refused entry the server never had removes it', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.refuse = () => 'invalid amount_cents';
  await save(phone, 't1', 666);
  await phone.sync.syncNow();
  await phone.db.discardConflict('transactions', 't1');
  await phone.sync.syncNow();
  assert.equal(await phone.db.getById('transactions', 't1'), undefined);
});

test('discarding leaves an entry nobody refused alone', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  await phone.db.discardConflict('transactions', 't1');
  assert.equal(await amount(phone, 't1'), 1000);
});

// --- a server put back from a backup --------------------------------------

// Two devices in step, a backup, something more happens, and the backup is put
// back. `then` is what happened in between.
async function restoredHousehold(then) {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const one = await newDevice(server, 'one');
  const two = await newDevice(server, 'two');
  await save(one, 'old', 1000);
  await save(one, 'other', 5000);
  await one.sync.syncNow();
  await two.sync.syncNow();
  const copy = server.backup();
  setClock('2026-12-02T10:00:00Z');
  await then({ server, one, two });
  server.restore(copy);
  setClock('2026-12-03T10:00:00Z');
  return { server, one, two };
}

test('entries made after the backup go back to the server', async () => {
  const { server, one, two } = await restoredHousehold(async ({ one }) => {
    await save(one, 'new', 2000);
    await one.sync.syncNow();
  });
  assert.equal(server.row('transactions', 'new'), undefined);
  await two.sync.syncNow();
  await one.sync.syncNow();
  assert.equal(server.row('transactions', 'new').amount_cents, 2000);
  await two.sync.syncNow();
  assert.equal(await amount(two, 'new'), 2000);
  for (const device of [one, two]) {
    const { state, pending } = await device.state();
    assert.deepEqual([state, pending], ['synced', 0]);
  }
});

test('corrections and deletions made after the backup still stand', async () => {
  const { server, one, two } = await restoredHousehold(async ({ one }) => {
    await save(one, 'old', 1500);
    await save(one, 'other', 5000, { deleted: 1 });
    await one.sync.syncNow();
  });
  // The other device never saw them: it must not be the one that decides.
  await two.sync.syncNow();
  await one.sync.syncNow();
  await two.sync.syncNow();
  assert.equal(await amount(two, 'old'), 1500);
  assert.equal(server.row('transactions', 'other').deleted, 1);
  assert.equal((await two.db.getById('transactions', 'other')).deleted, 1);
});

test('only what the server is missing is sent back', async () => {
  const { server, one } = await restoredHousehold(async ({ one }) => {
    await save(one, 'new', 2000);
    await one.sync.syncNow();
  });
  server.requests.length = 0;
  await one.sync.syncNow();
  assert.deepEqual(server.requests.map((r) => r.changes.map((c) => c.row.id)),
    [[], ['new']]);
  await one.sync.syncNow();
  assert.equal(server.requests.at(-1).last_seq, 3);
  assert.equal(server.requests.at(-1).changes.length, 0);
});

test('an edit waiting since before the restoration is sent once', async () => {
  const { server, one, two } = await restoredHousehold(async ({ server, one }) => {
    server.online = false;
    await save(one, 'old', 1700);
    await one.sync.syncNow();
    server.online = true;
  });
  await one.sync.syncNow();
  await two.sync.syncNow();
  assert.equal(await amount(two, 'old'), 1700);
  assert.equal((await one.state()).pending, 0);
});

test('closing the app halfway through loses nothing', async () => {
  const { server, one } = await restoredHousehold(async ({ one }) => {
    await save(one, 'new', 2000);
    await one.sync.syncNow();
  });
  // Something else arrived from another device before this one came back.
  server.store('transactions', expense('elsewhere', 700));
  const { changes } = structuredClone(await (await fetch(`${server.url}/api/sync`, {
    body: JSON.stringify({ last_seq: 0, generation: '', changes: [] }),
  })).json());
  await one.db.meetGeneration('g1+', changes);   // and here it is closed
  await one.reopen();
  await one.sync.syncNow();
  assert.equal(await amount(one, 'elsewhere'), 700);
  assert.equal(server.row('transactions', 'new').amount_cents, 2000);
});

test('a refused entry goes on waiting for its answer', async () => {
  const { server, one } = await restoredHousehold(async ({ server, one }) => {
    server.refuse = (row) => (row.id === 'bad' ? 'invalid amount' : null);
    await save(one, 'bad', 1);
    await one.sync.syncNow();
  });
  server.requests.length = 0;
  await one.sync.syncNow();
  assert.equal(server.requests.flatMap((r) => r.changes).length, 0);
  assert.equal((await one.state()).refused, 1);
});

test('a read-only device takes the restored version and queues nothing', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const viewer = await newDevice(server, 'viewer', { role: 'viewer' });
  server.store('transactions', expense('old', 1000));
  await viewer.sync.syncNow();
  const copy = server.backup();
  server.store('transactions', expense('new', 2000));
  await viewer.sync.syncNow();
  server.restore(copy);
  server.refuse = () => 'read_only';
  await viewer.sync.syncNow();
  assert.equal((await viewer.db.pendingChanges()).length, 0);
  assert.equal(await amount(viewer, 'new'), 2000);

  // Given an editor's code, it can bring back what the others no longer have.
  server.refuse = () => null;
  await viewer.db.updateBudget(viewer.budget.key, { role: 'editor' });
  await viewer.sync.syncNow();
  assert.equal(server.row('transactions', 'new').amount_cents, 2000);
});

test('a phone re-attached to an empty budget fills it', async () => {
  // The server is gone and nobody had a backup: this device is the backup.
  setClock('2026-12-01T10:00:00Z');
  const lost = newServer();
  const phone = await newDevice(lost, 'phone');
  await save(phone, 't1', 1000);
  await phone.sync.syncNow();
  const server = newServer('another');
  await phone.db.updateBudget(phone.budget.key, { base_url: server.url });
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1').amount_cents, 1000);
});

test('the first sync after the update sends nothing it does not have to', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.speaksOfGenerations = false;   // as both were, before
  await save(phone, 't1', 1000);
  await phone.sync.syncNow();
  assert.equal(await phone.db.getMeta('last_seq'), 1);
  server.speaksOfGenerations = true;
  server.requests.length = 0;
  await phone.sync.syncNow();
  assert.deepEqual(server.requests.map((r) => r.changes.length), [0]);
  assert.equal(await phone.db.getMeta('last_seq'), 1);
});

// --- a budget of many years ------------------------------------------------

// More than are stored in one go, so that something can happen in between.
const MANY = 1200;
const numbered = (n) => `t${String(n).padStart(4, '0')}`;

async function longHousehold() {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  for (let n = 0; n < MANY; n += 1) server.store('transactions', expense(numbered(n), 1000));
  return { server, phone: await newDevice(server, 'phone') };
}

test('a sync with nothing new does not read the budget', async () => {
  const { phone } = await longHousehold();
  await phone.sync.syncNow();
  await phone.state();
  phone.profile.workDone();
  await phone.sync.syncNow();
  assert.equal((await phone.state()).state, 'synced');
  assert.equal(phone.profile.workDone().rowsRead, 0);
});

test('many entries are stored in few steps', async () => {
  const { server, phone } = await longHousehold();
  phone.profile.workDone();
  await phone.sync.syncNow();
  assert.ok(phone.profile.workDone().writes < 20);
  assert.equal((await phone.db.getLive('transactions')).length, MANY);
  assert.equal(await phone.db.getMeta('last_seq'), MANY);

  // And the same the other way: a budget that is only on this device.
  const empty = newServer('another');
  await phone.db.updateBudget(phone.budget.key, { base_url: empty.url });
  phone.profile.workDone();
  await phone.sync.syncNow();
  assert.ok(phone.profile.workDone().writes < 40);
  assert.equal((await phone.state()).pending, 0);
  assert.deepEqual(empty.row('transactions', numbered(7)).amount_cents,
    server.row('transactions', numbered(7)).amount_cents);
});

test('an edit saved while many entries are being stored is not lost', async () => {
  const { server, phone } = await longHousehold();
  const last = numbered(MANY - 1);
  setClock('2026-12-01T11:00:00Z');
  const running = phone.sync.syncNow();
  while (!await phone.db.getById('transactions', numbered(0))) { /* not yet */ }
  await save(phone, last, 2500);
  await running;
  assert.equal(await amount(phone, last), 2500);
  // Not past the version that was let by, which also says that there was one:
  // the edit came before the last of them were stored.
  assert.equal(await phone.db.getMeta('last_seq'), MANY - 1);
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', last).amount_cents, 2500);
  assert.deepEqual(await phone.state(), { state: 'synced', pending: 0, refused: 0 });
});

test('the cursor waits for the first entry let by, wherever it was', async () => {
  const { server, phone } = await longHousehold();
  server.onRequest = async () => {
    server.onRequest = null;
    setClock('2026-12-01T11:00:00Z');
    await save(phone, numbered(30), 2500);
    await save(phone, numbered(MANY - 5), 2500);
  };
  await phone.sync.syncNow();
  assert.equal(await phone.db.getMeta('last_seq'), 30);
});

// --- a device updated from 1.2 ----------------------------------------------

test('what was unsent or refused before the update still is', async () => {
  const { server, phone } = await withRefusedEntry();
  server.online = false;
  await save(phone, 't2', 2000);
  await phone.sync.syncNow();
  const before = await phone.state();
  assert.deepEqual([before.pending, before.refused], [1, 1]);
  phone.profile.goBackTo(2, { withoutIndexes: ['pending', 'refused'] });
  await phone.reopen();
  assert.deepEqual(await phone.db.unsettledCounts(), { pending: 1, refused: 1 });
  assert.deepEqual((await phone.db.conflictRows()).map(({ row }) => row.id), ['t1']);

  // Nothing is missing on this device, so it does not ask for everything again.
  server.online = true;
  server.requests.length = 0;
  await phone.sync.syncNow();
  const [{ last_seq, generation }] = server.requests;
  assert.deepEqual([last_seq, generation], [1, 'g1']);
  assert.equal(server.row('transactions', 't2').amount_cents, 2000);
});

test('an update that waits for another tab says so, and then goes on', async () => {
  const phone = await newDevice(newServer(), 'phone');
  await save(phone, 't1', 1000);
  phone.profile.goBackTo(2, { withoutIndexes: ['pending', 'refused'] });
  const closeTab = phone.profile.openInAnotherTab();
  const before = phone.db;
  const opening = phone.reopen();
  while (phone.db === before) await new Promise(setImmediate);
  await new Promise((resolve) => { phone.db.whenBlocked(resolve); });
  closeTab();
  await opening;
  assert.equal(await amount(phone, 't1'), 1000);
});

// --- a server newer than the app ------------------------------------------

const goal = (id) => ({
  id, name: 'Holiday', updated_at: '2026-12-01T10:00:00.000Z', deleted: 0,
});

test('a kind of row this app does not know keeps nothing else out', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.store('goals', goal('g1'));
  server.store('transactions', expense('t1', 1000));
  await phone.sync.syncNow();
  assert.equal((await phone.state()).state, 'synced');
  assert.equal(await amount(phone, 't1'), 1000);
  await phone.sync.syncNow();
  assert.equal(server.requests.at(-1).last_seq, 2);
});

test('once the app has a place for them, they are asked for again', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await phone.sync.syncNow();
  const asset = { ...goal('a1'), asset_class: 'etf' };
  // As an app without the investments leaves things: the row went by.
  server.store('assets', asset);
  await phone.sync.syncNow();
  await phone.state();   // the page has finished with its database
  phone.profile.goBackTo(1, {
    without: ['assets', 'investment_transactions', 'valuations'],
  });
  await phone.reopen();
  assert.equal(await phone.db.getById('assets', 'a1'), undefined);
  await phone.sync.syncNow();
  assert.equal((await phone.db.getById('assets', 'a1')).name, 'Holiday');
});

// --- what already worked, and has to go on working ------------------------

test('an entry travels from one device to another', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const one = await newDevice(server, 'one');
  const two = await newDevice(server, 'two');
  await save(one, 't1', 1000);
  await one.sync.syncNow();
  await two.sync.syncNow();
  assert.equal(await amount(two, 't1'), 1000);
  const { state, pending } = await one.state();
  assert.deepEqual([state, pending], ['synced', 0]);
});

test('an entry made offline waits, and leaves when the server is back', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.online = false;
  await save(phone, 't1', 1000);
  await phone.sync.syncNow();
  const { state, pending } = await phone.state();
  assert.deepEqual([state, pending], ['unreachable', 1]);
  server.online = true;
  await phone.sync.syncNow();
  assert.equal(server.row('transactions', 't1').amount_cents, 1000);
});

test('what an entry refers to leaves before it, without this device’s own marks', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await save(phone, 't1', 1000);
  await phone.sync.syncNow();
  server.requests.length = 0;
  await phone.db.putLocal('transactions', {
    ...await phone.db.getById('transactions', 't1'), category: 'Boats',
  });
  await phone.db.putLocal('categories', { id: 'c1', name: 'Boats', subcategories: [] });
  await phone.db.putLocal('users', { id: 'u1', name: 'Alex' });
  await phone.sync.syncNow();
  const [{ changes }] = server.requests;
  assert.deepEqual(changes.map(({ table }) => table), ['users', 'categories', 'transactions']);
  assert.deepEqual(
    Object.keys(changes[2].row).filter((field) => /^_|budget_id|server_seq/.test(field)), []);
});

test('a newer version from elsewhere waits behind an unsent edit', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  server.store('transactions', expense('t1', 1000));
  server.onRequest = async () => {
    server.onRequest = null;
    setClock('2026-12-01T11:00:00Z');
    await save(phone, 't1', 2500);
  };
  await phone.sync.syncNow();
  assert.equal(await amount(phone, 't1'), 2500);
  // Not past the version it skipped: that one has to stay reachable.
  assert.equal(await phone.db.getMeta('last_seq'), 0);
});

test('a device says that it can divide in any parts, and gets no more rows for it', async () => {
  // The server undoes the equal parts of an app that does not say so. Its answer
  // is still 2: another number would mean everything has to be fetched again.
  const server = newServer();
  server.store('transactions', expense('t1', 1000));
  const phone = await newDevice(server, 'phone');
  await phone.sync.syncNow();
  await phone.db.setMeta('format', 2); // what 1.2 to 1.4 had noted
  server.requests.length = 0;
  await phone.sync.syncNow();
  assert.deepEqual(server.requests.map((r) => [r.format, r.last_seq]), [[3, 1]]);
});

test('a read-only device cannot write', async () => {
  const phone = await newDevice(newServer(), 'viewer', { role: 'viewer' });
  await assert.rejects(save(phone, 't1', 1000));
});

// --- coming back to the app -----------------------------------------------

// The page of a phone that is put away and taken out again. The ticks of the
// loop are half a minute apart, so within a test there are none.
async function loopOn(device) {
  const page = Object.assign(new EventTarget(), { hidden: false });
  globalThis.document = page;
  globalThis.window = new EventTarget();
  device.sync.startSyncLoop();
  const show = async (hidden) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  return {
    putAway: () => show(true),
    takeOut: () => show(false),
    end() {
      device.sync.stopSyncLoop();
      delete globalThis.document;
      delete globalThis.window;
    },
  };
}

test('a phone taken out again asks the server at once', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await phone.sync.syncNow();
  const pocket = await loopOn(phone);
  try {
    await pocket.putAway();
    server.store('transactions', expense('t1', 1000));
    assert.equal(server.requests.length, 1);
    await pocket.takeOut();
    assert.equal(server.requests.length, 2);
    assert.equal(await amount(phone, 't1'), 1000);
  } finally {
    pocket.end();
  }
});

test('a request cut off by leaving is made again on return', async () => {
  setClock('2026-12-01T10:00:00Z');
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  const pocket = await loopOn(phone);
  try {
    await save(phone, 't1', 1000);
    // The request that was under way: it fails only once the app is back.
    let cutOff;
    server.onRequest = () => new Promise((_, reject) => {
      server.onRequest = null;
      cutOff = () => reject(new TypeError('Load failed'));
    });
    phone.sync.syncNow();
    await settle();
    await pocket.putAway();
    await pocket.takeOut();
    assert.equal(server.row('transactions', 't1'), undefined);
    cutOff();
    await settle();
    assert.equal(server.row('transactions', 't1').amount_cents, 1000);
  } finally {
    pocket.end();
  }
});
