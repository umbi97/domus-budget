// The budget as the screens read it, and how it stands with the server.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, newServer } from './household.mjs';

const { createStore } = await import('../../app/src/core/replica.js');
const { awayAfter, rungOf, leftOver } = await import('../../app/src/core/connection.js');

// --- the copy in memory -----------------------------------------------------

// Reads that finish when the test says so, to put them in the wrong order.
function reads() {
  const waiting = [];
  const read = () => new Promise((resolve) => { waiting.push(resolve); });
  return { read, waiting };
}

test('a slow read does not put back what a later one replaced', async () => {
  const { read, waiting } = reads();
  const store = createStore(read);
  const drawn = [];
  store.subscribe(() => drawn.push(store.current()));

  const first = store.refresh();
  const second = store.refresh();
  waiting[1]('after the save');
  await second;
  waiting[0]('before the save');
  await first;

  assert.equal(store.current(), 'after the save');
  assert.deepEqual(drawn, ['after the save']);
});

test('reads that finish in order are each shown', async () => {
  const { read, waiting } = reads();
  const store = createStore(read);
  const first = store.refresh();
  const second = store.refresh();
  waiting[0]('one');
  await first;
  assert.equal(store.current(), 'one');
  waiting[1]('two');
  await second;
  assert.equal(store.current(), 'two');
});

test('a screen that is gone is not told any more', async () => {
  const store = createStore(async () => 'x');
  let told = 0;
  const leave = store.subscribe(() => { told += 1; });
  await store.refresh();
  leave();
  await store.refresh();
  assert.equal(told, 1);
});

// --- one word for the connection --------------------------------------------

const at = (state, pending = 0, refused = 0) => ({ state, pending, refused });

test('synced means that nothing is left on this device alone', () => {
  assert.equal(rungOf(at('synced')), 'synced');
  assert.equal(rungOf(at('synced', 2)), 'waiting');
  assert.equal(rungOf(at('synced', 0, 1)), 'refused');
  // Refused comes first: waiting sorts itself out, that does not.
  assert.equal(rungOf(at('synced', 2, 1)), 'refused');
});

test('what stops everything is said before what is left over', () => {
  assert.equal(rungOf(at('offline', 2, 1)), 'offline');
  assert.equal(rungOf(at('unreachable', 2)), 'unreachable');
  assert.equal(rungOf(at('revoked', 2)), 'revoked');
  assert.equal(rungOf(at('code_required')), 'code');
  assert.equal(rungOf(at('syncing', 2)), 'syncing');
  assert.equal(rungOf(at('idle')), 'idle');
});

test('a server out of reach stays so until it answers', () => {
  const after = (...states) => states.reduce(awayAfter, false);
  assert.equal(after('syncing'), false);
  for (const state of ['offline', 'unreachable']) {
    assert.equal(after('syncing', state), true);
    assert.equal(after(state, 'syncing'), true, 'asking again is not an answer');
    for (const answer of ['synced', 'read_only', 'conflict', 'revoked']) assert.equal(after(state, 'syncing', answer), false);
  }
});

test('nothing is said twice, and nothing is left out', () => {
  assert.deepEqual(leftOver(at('offline', 2, 1)), { pending: 2, refused: 1 });
  assert.deepEqual(leftOver(at('synced', 2)), { pending: 0, refused: 0 });
  assert.deepEqual(leftOver(at('synced', 2, 1)), { pending: 2, refused: 0 });
});

// --- everything at once, and out to a file -----------------------------------

const stamped = (at) => ({ created_at: at, updated_at: at, deleted: 0, device_id: 'd' });

test('members keep the order they joined in, on every device', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  const joined = (id, day) => server.store('users',
    { id, name: id, ...stamped(`2026-01-0${day}T00:00:00Z`) });
  joined('ada', 2);
  joined('zoe', 1);
  joined('bea', 2);
  server.store('users', { id: 'gone', name: 'Gone', ...stamped('2025-01-01T00:00:00Z'), deleted: 1 });
  await phone.sync.syncNow();
  const { users } = await phone.replica.readReplica();
  assert.deepEqual(users.map((user) => user.id), ['zoe', 'ada', 'bea']);
});

test('the file has every table, what was deleted, and no trace of other budgets', async () => {
  const server = newServer();
  const phone = await newDevice(server, 'phone');
  await phone.db.addBudget({ remote_uid: 'b2', remote_id: 'b2', name: 'Other',
    base_url: newServer().url, token: 'x', role: 'editor' });
  // Following another budget loads the app again, which here is done by hand.
  globalThis.location = { reload() {} };
  // By name: they are listed by their key, which is random.
  const budgets = await phone.db.listBudgets();
  const [home, other] = ['Home', 'Other'].map((name) => budgets.find((b) => b.name === name));
  await phone.db.setActiveBudget(other.key);
  await phone.reopen();
  await phone.db.putLocal('users', { id: 'u2', name: 'Elsewhere' });
  await phone.db.setActiveBudget(home.key);
  await phone.reopen();
  await phone.db.putLocal('users', { id: 'u1', name: 'Alex' });
  await phone.db.putLocal('users', { ...await phone.db.getById('users', 'u1'), deleted: 1 });

  const dump = await phone.exports.exportBudget();
  assert.equal(dump.budget, 'Home');
  assert.deepEqual(Object.keys(dump).slice(2), phone.db.TABLES);
  assert.deepEqual(dump.users.map(({ id, deleted }) => [id, deleted]), [['u1', 1]]);
  assert.ok(!('budget_id' in dump.users[0]));
  assert.doesNotMatch(JSON.stringify(dump), /Elsewhere|"token"/);
});
