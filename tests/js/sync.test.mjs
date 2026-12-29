// What a sync may and may not do to an entry.
//
// The rule under test is always the same one: nothing a person typed on this
// device disappears without the server having it, and two devices that have
// both synced show the same figures. Each test here is a way that used to fail.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newServer, newDevice, setClock } from './household.mjs';

const { nowIso } = await import('../../webapp/js/util.js');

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

test('a read-only device cannot write', async () => {
  const phone = await newDevice(newServer(), 'viewer', { role: 'viewer' });
  await assert.rejects(save(phone, 't1', 1000));
});
