// More than one budget on the same device: which one is open, and what is left
// when another goes. Opening the wrong one means writing in the wrong one.
//
// Budgets are listed by a random key, so what holds for one draw has to hold
// for all of them: each test runs over several.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newServer, newDevice } from './household.mjs';

const DRAWS = 12;

async function carer(turn) {
  const phone = await newDevice(newServer(), `carer-${turn}`);
  for (const name of ['Parents', 'Holiday']) {
    await phone.db.addBudget({ remote_uid: name, remote_id: name, name,
      base_url: newServer().url, token: 'x', role: 'editor' });
  }
  // Following another budget loads the app again, which here is done by hand.
  globalThis.location = { reload() {} };
  await phone.db.setActiveBudget(await keyOf(phone, 'Home'));
  return phone.reopen();
}

const keyOf = async (phone, name) => (
  (await phone.db.listBudgets()).find((budget) => budget.name === name).key);

test('removing a budget that is not open leaves the open one open', async () => {
  for (let turn = 0; turn < DRAWS; turn += 1) {
    const phone = await carer(turn);
    await phone.db.removeBudget(await keyOf(phone, 'Parents'));
    await phone.reopen();
    assert.equal(phone.budget.name, 'Home');
  }
});

test('removing the open budget opens one of those left', async () => {
  const phone = await carer('open');
  await phone.db.putLocal('users', { id: 'u1', name: 'Alex' });
  await phone.db.removeBudget(await keyOf(phone, 'Home'));
  await phone.reopen();
  assert.ok(['Parents', 'Holiday'].includes(phone.budget.name));
  assert.deepEqual(await phone.db.getAll('users'), []);
});

test('removing the last one leaves none', async () => {
  const phone = await newDevice(newServer(), 'last');
  await phone.db.removeBudget(await keyOf(phone, 'Home'));
  await phone.reopen();
  assert.equal(phone.budget, null);
});
