// From a bank's file to entries: nothing twice, names that are known, and what
// is stored in the end.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, newServer, setClock } from './household.mjs';

const {
  descriptionOf, entriesOf, findings, gather, identify, isImported, keyOf, nameOf, recall, setApart,
  withoutCommon,
} = await import('../../app/src/core/importing.js');

const move = (day, cents, name, over = {}) => ({
  line: 0, day, cents, name, details: '', currency: '', problem: '', ...over,
});
const typed = (date, cents, subject, over = {}) => ({
  id: `${subject}-${date}-${cents}`, date, direction: 'expense', amount_cents: cents, subject,
  description: '', category: 'Food', subcategory: 'Groceries', updated_at: `${date}T10:00:00Z`, ...over,
});
const none = { transactions: [], invoices: [], contracts: [] };
const ids = (items, budget = 'home') => identify(items, budget).map((one) => one.id);
const why = (items, replica, more) => {
  const known = identify(items, 'home');
  const found = findings(known, { ...none, ...replica }, more);
  return known.map((one) => found.get(one.id)?.why ?? '');
};

// --- the same movement ---------------------------------------------------------

test('a movement has the same id in every file it is in', () => {
  const december = [move('2026-12-01', -150, 'Bar'), move('2026-12-02', -3000, 'Lidl')];
  const [bar, lidl] = ids(december);
  assert.deepEqual(ids([move('2026-11-30', -100, 'Coop'), ...december]).slice(1), [bar, lidl]);
  assert.deepEqual(ids([move('2026-12-02', -3000, 'LIDL')]), [lidl]);
  assert.ok(isImported(bar) && !isImported('5f0c'));
  // What the ledger takes for a repetition.
  assert.ok(!bar.includes(':'));
});

test('and another one when anything about it is another', () => {
  const [one] = ids([move('2026-12-01', -150, 'Bar')]);
  for (const other of [move('2026-12-02', -150, 'Bar'), move('2026-12-01', 150, 'Bar'),
    move('2026-12-01', -151, 'Bar'), move('2026-12-01', -150, 'Ba', { details: 'r' })]) {
    assert.notEqual(ids([other])[0], one);
  }
  // A device can hold two budgets, and the same file can go into both.
  assert.notEqual(ids([move('2026-12-01', -150, 'Bar')], 'office')[0], one);
});

test('two coffees on the same day are two', () => {
  const coffee = move('2026-12-01', -150, 'Bar');
  const [first, second] = ids([coffee, coffee]);
  assert.notEqual(first, second);
  // The file downloaded at noon had the first only.
  assert.deepEqual(ids([coffee]), [first]);
  assert.equal(new Set(ids(Array(500).fill(coffee))).size, 500);
});

// --- what is here already ---------------------------------------------------------

test('a file imported again adds nothing', () => {
  const items = [move('2026-12-01', -150, 'Bar'), move('2026-12-02', -3000, 'Lidl')];
  const transactions = [typed('2026-12-01', 150, 'Coffee', { id: ids(items)[0] })];
  assert.deepEqual(why(items, { transactions }), ['imported', '']);
  assert.deepEqual(why(items, {}, { gone: new Set([ids(items)[1]]) }), ['', 'deleted']);
});

test('one that was typed is recognised by the amount, a few days apart', () => {
  const transactions = [typed('2026-12-10', 3000, 'Groceries')];
  const on = (day, cents = -3000) => why([move(day, cents, 'POS LIDL')], { transactions })[0];
  assert.deepEqual(['2026-12-04', '2026-12-05', '2026-12-10', '2026-12-15', '2026-12-16'].map((day) => on(day)),
    ['', 'similar', 'similar', 'similar', '']);
  assert.equal(on('2026-12-10', 3000), '', 'the same amount the other way is something else');
  assert.equal(on('2026-12-10', -3001), '');
});

test('each entry stands for one movement, the closest', () => {
  const transactions = [typed('2026-12-10', 150, 'Coffee')];
  assert.deepEqual(why([move('2026-12-08', -150, 'Bar'), move('2026-12-11', -150, 'Bar'),
    move('2026-12-13', -150, 'Bar')], { transactions }), ['', 'similar', '']);
  // Across the end of a year, and of a February.
  assert.deepEqual(why([move('2027-01-03', -150, 'Bar')],
    { transactions: [typed('2026-12-30', 150, 'Coffee')] }), ['similar']);
});

test('one that came from a file is known by its id, or by the very same day', () => {
  const [first, second] = [move('2026-12-10', -150, 'Bar'), move('2026-12-11', -150, 'Bar')];
  const transactions = [typed('2026-12-10', 150, 'Bar', { id: ids([first])[0] })];
  assert.deepEqual(why([second], { transactions }), [''], 'the coffee of the day after is another one');
  assert.deepEqual(why([{ ...first, name: 'BAR ROMA' }], { transactions }), ['similar'],
    'the bank has changed what it writes');
  assert.deepEqual(why([first, second], { transactions }), ['imported', '']);
});

test('refunds, income, invoices and contracts are recognised as well', () => {
  const transactions = [typed('2026-12-10', -2000, 'Zara'),
    typed('2026-12-10', 90000, 'Pay', { direction: 'income' })];
  const invoices = [{ id: 'v1', payment_date: '2026-12-12', amount_cents: 50000 },
    { id: 'v2', payment_date: null, amount_cents: 60000 }];
  const contracts = [{ id: 'c1', payment_date: '2026-12-12', amount_cents: 70000 }];
  const items = [2000, 90000, 50000, 60000, 70000, -90000].map((cents) => move('2026-12-11', cents, 'x'));
  assert.deepEqual(why(items, { transactions, invoices, contracts }),
    ['similar', 'similar', 'similar', '', 'similar', '']);
  const known = identify(items, 'home');
  const found = findings(known, { transactions, invoices, contracts });
  assert.deepEqual([found.get(known[2].id).table, found.get(known[2].id).row.id], ['invoices', 'v1']);
});

test('another currency is not added up with this one, unless somebody says so', () => {
  const items = ['EUR', 'USD', ''].map((currency, i) => move(`2026-12-0${i + 1}`, -100, 'x', { currency }));
  assert.deepEqual(why(items, {}, { currency: 'EUR' }), ['', 'currency', '']);
  assert.deepEqual(why([move('', -100, 'x', { problem: 'day' })], {}, { currency: 'EUR' }), ['problem']);
});

// --- names ---------------------------------------------------------------------------

test('the same shop is the same name, whatever the bank writes around it', () => {
  const texts = ['PAGAMENTO POS DEL 13/12/2026 14:30 CARTA *1234 ESSELUNGA MILANO',
    'Pagamento POS del 02/12/2026 09.05 carta *9876 Esselunga  Milano'];
  assert.equal(keyOf(texts[0]), 'pagamento pos del carta esselunga milano');
  assert.equal(keyOf(texts[1]), keyOf(texts[0]));
  assert.equal(nameOf(texts[0]), 'PAGAMENTO POS DEL CARTA ESSELUNGA MILANO');
  assert.equal(keyOf('Caffè Q8, H&M'), 'caffe q8 h&m');
  assert.equal(nameOf('Bonifico - 12345'), 'Bonifico');
  // Nothing but numbers is still a name.
  assert.equal(keyOf('12345'), '12345');
  assert.equal(nameOf('12345'), '12345');
});

const place = (memory) => ({ category: memory.category, subcategory: memory.subcategory });
const groupsOf = (items, transactions = [], where = place) => (
  gather(identify(items, 'home'), recall(transactions), where));
const brief = (groups) => groups.map((one) => [one.name, one.kind, one.subcategory, one.items.length]);

test('names nobody has filed yet are asked about once each, the biggest first', () => {
  const groups = groupsOf([move('2026-12-01', -150, 'Bar 54'), move('2026-12-02', -9000, 'POS 1111 LIDL'),
    move('2026-12-03', -900, 'POS 2222 LIDL'), move('2026-12-04', 100, 'Bar 54'), move('2026-12-05', -200, 'Coop')]);
  assert.deepEqual(brief(groups), [['POS LIDL', 'expense', '', 2], ['Coop', 'expense', '', 1],
    ['Bar 54', 'expense', '', 1], ['Bar 54', 'income', '', 1]]);
  assert.ok(groups.every((one) => !one.known && one.people === null));
});

test('a name typed once is found inside what the bank writes', () => {
  const groups = groupsOf([move('2026-12-01', -150, 'POS 1234 ESSELUNGA MILANO'),
    move('2026-12-02', -250, 'Pagamento', { details: 'Esselunga 77 Torino' }), move('2026-12-03', -10, 'ESSELUNGACASA')],
  [typed('2026-11-01', 100, 'Esselunga'), typed('2026-11-01', 100, 'Es')]);
  assert.deepEqual(brief(groups), [['Esselunga', 'expense', 'Groceries', 2], ['ESSELUNGACASA', 'expense', '', 1]]);
  // The longest that fits: it says more.
  assert.deepEqual(brief(groupsOf([move('2026-12-01', -150, 'BAR ROMA SRL')], [
    typed('2026-11-02', 100, 'Bar'), typed('2026-11-01', 100, 'Bar Roma', { subcategory: 'Out' }),
  ])), [['Bar Roma', 'expense', 'Out', 1]]);
});

test('the words every line of the bank opens or closes with are not part of the name', () => {
  const left = (names) => [...withoutCommon(names).values()];
  assert.deepEqual(left(['PAGAMENTO POS LIDL', 'Pagamento Pos COOP', 'PAGAMENTO POS BAR ROMA', 'PAGAMENTO POS BAR SPORT',
    'PAGAMENTO POS', 'BONIFICO MARIO', 'STIPENDIO', 'CANONE']),
  ['LIDL', 'COOP', 'BAR ROMA', 'BAR SPORT', 'PAGAMENTO POS', 'BONIFICO MARIO', 'STIPENDIO', 'CANONE']);
  // Four names are too few of thirteen, and three too few of any.
  const amazon = ['Amazon EU', 'Amazon Prime', 'Amazon Music', 'Amazon Pay'];
  const others = [...'abcdefghi'];
  assert.deepEqual(left([...amazon, ...others]), [...amazon, ...others]);
  assert.deepEqual(left(['Bar A', 'Bar B', 'Bar C']), ['Bar A', 'Bar B', 'Bar C']);
  // It stops where the names part, and not at the word some still share.
  const some = [...amazon, ...others.slice(0, 5)];
  assert.deepEqual(left(some.map((name) => `Card ${name}`)), some);
  // At the end as well, and never the whole of it.
  assert.deepEqual(left(['LIDL Carta N.', 'COOP Carta N.', 'BAR ROMA Carta N.', 'Pos ZARA Carta N.', 'Carta N.']),
    ['LIDL', 'COOP', 'BAR ROMA', 'Pos ZARA', 'Carta N.']);
  // The name somebody chose is not touched, and the bank's words are kept.
  const items = ['LIDL', 'COOP', 'ZARA', 'IKEA'].map((shop, i) => move('2026-12-01', -1 - i, `POS ${shop}`));
  const groups = groupsOf(items, [typed('2026-11-01', 1, 'Pos Ikea')]);
  assert.deepEqual(groups.map((one) => one.name), ['Pos Ikea', 'POS ZARA', 'POS COOP', 'POS LIDL']);
  const five = groupsOf([...items, move('2026-12-02', -9, 'POS OVS')]).map((one) => ({ ...one, category: 'C', subcategory: 'S' }));
  assert.deepEqual(entriesOf(five, () => true, ['anna'])[0], { ...entriesOf(five, () => true, ['anna'])[0],
    subject: 'OVS', description: 'POS OVS' });
});

test('the last time it was filed is the one that counts', () => {
  const rows = [typed('2026-11-05', 1, 'Lidl', { subcategory: 'New' }), typed('2026-11-01', 1, 'Lidl')];
  for (const list of [rows, rows.toReversed()]) {
    assert.equal(groupsOf([move('2026-12-01', -1, 'LIDL')], list)[0].subcategory, 'New');
  }
});

test('a name given to what was imported is given again', () => {
  const item = move('2026-11-01', -100, 'SUPERMERCATO 0012 SRL', { details: 'card 1' });
  const [entry] = entriesOf(groupsOf([item]).map((one) => ({
    ...one, name: 'Corner shop', category: 'Food', subcategory: 'Groceries',
  })), () => true, ['anna']);
  assert.equal(entry.description, 'SUPERMERCATO 0012 SRL · card 1');
  const next = [move('2026-12-01', -200, 'SUPERMERCATO 0077 SRL', { details: 'card 2' })];
  assert.deepEqual(brief(groupsOf(next, [entry])), [['Corner shop', 'expense', 'Groceries', 1]]);
  // The description of an entry somebody typed is theirs, not the bank's.
  assert.deepEqual(brief(groupsOf(next, [{ ...entry, id: 'typed' }])), [['SUPERMERCATO SRL', 'expense', '', 1]]);
});

test('money back from where some was spent is a refund', () => {
  const spent = [typed('2026-11-01', 100, 'Zara', { category: 'Clothes', subcategory: 'Adults' })];
  const back = [move('2026-12-01', 3000, 'ZARA')];
  assert.deepEqual(brief(groupsOf(back, spent)), [['Zara', 'refund', 'Adults', 1]]);
  // Unless what comes from there has been income before.
  const pays = typed('2026-10-01', 100, 'Zara', { direction: 'income', category: 'Income', subcategory: 'Salary' });
  assert.deepEqual(brief(groupsOf(back, [...spent, pays])), [['Zara', 'income', 'Salary', 1]]);
  // What went out to somebody who only ever paid is not known.
  assert.deepEqual(brief(groupsOf([move('2026-12-01', -5, 'Zara')], [pays])), [['Zara', 'expense', '', 1]]);
});

test('a category that is gone is asked for again, and the name stays', () => {
  const [group] = groupsOf([move('2026-12-01', -5, 'lidl')], [typed('2026-11-01', 100, 'Lidl')], () => null);
  assert.deepEqual([group.name, group.category, group.known], ['Lidl', '', false]);
});

test('one can be filed apart from the others of its name', () => {
  const groups = groupsOf([move('2026-12-01', -1, 'A'), move('2026-12-02', -2, 'A'), move('2026-12-03', -3, 'B')]);
  const one = groups[0].items[1].id;
  const next = setApart(groups, one);
  assert.deepEqual(next.map((group) => group.items.map((item) => item.cents)), [[-1], [-2], [-3]]);
  assert.equal(new Set(next.map((group) => group.id)).size, 3);
  assert.deepEqual(setApart(next, one), next, 'it is alone already');
});

// --- the entries --------------------------------------------------------------------

test('what is stored: signs, shares, and what the bank wrote', () => {
  const groups = groupsOf([move('2026-12-01', -1001, 'POS 11111 LIDL', { details: 'x' }), move('2026-12-02', 500, 'Zara'),
    move('2026-12-03', 90000, 'Acme'), move('2026-12-04', -7, 'Unfiled')]);
  const file = { 'POS LIDL': { name: ' Lidl ' }, Zara: { kind: 'refund', people: ['bruno'] }, Acme: {} };
  const rows = entriesOf(groups.map((one) => (file[one.name]
    ? { ...one, ...file[one.name], category: 'C', subcategory: 'S' } : one)), () => true, ['anna', 'bruno']);
  assert.deepEqual(rows.map(({ id, ...row }) => row).sort((a, b) => (a.date < b.date ? -1 : 1)), [
    { date: '2026-12-01', direction: 'expense', amount_cents: 1001, subject: 'Lidl', description: 'POS 11111 LIDL · x',
      category: 'C', subcategory: 'S', shares: [{ user_id: 'anna', share_cents: 501 }, { user_id: 'bruno', share_cents: 500 }] },
    { date: '2026-12-02', direction: 'expense', amount_cents: -500, subject: 'Zara', description: '',
      category: 'C', subcategory: 'S', shares: [{ user_id: 'bruno', share_cents: -500 }] },
    { date: '2026-12-03', direction: 'income', amount_cents: 90000, subject: 'Acme', description: '',
      category: 'C', subcategory: 'S', shares: [{ user_id: 'anna', share_cents: 45000 }, { user_id: 'bruno', share_cents: 45000 }] },
  ]);
  assert.ok(rows.every((row) => isImported(row.id)));
  assert.equal(descriptionOf('Bar', move('', -1, 'Bar', { details: 'late' })), 'late');
});

test('only what was chosen, and no text longer than the server takes', () => {
  const groups = groupsOf([move('2026-12-01', -1, 'x'.repeat(3000)), move('2026-12-02', -2, 'y')])
    .map((one) => ({ ...one, category: 'C', subcategory: 'S' }));
  const rows = entriesOf(groups, (item) => item.cents === -1, ['anna']);
  assert.deepEqual(rows.map((row) => [row.amount_cents, row.subject.length]), [[1, 2000]]);
});

// --- written to the budget -------------------------------------------------------------

const family = async (server, name) => {
  const device = await newDevice(server, name);
  await device.sync.syncNow();
  return device;
};
const rowsFor = (items) => entriesOf(groupsOf(items)
  .map((one) => ({ ...one, category: 'C', subcategory: 'S' })), () => true, ['anna'])
  .map((row) => ({ ...row, created_at: '2026-12-20T10:00:00.000Z', deleted: 0, device_id: 'd' }));

test('a text longer than the server takes is cut', () => {
  const [group] = groupsOf([move('2026-12-01', -1, 'x'.repeat(3000), { details: 'y'.repeat(3000) })]);
  const [row] = entriesOf([{ ...group, category: 'C', subcategory: 'S' }], () => true, ['anna']);
  assert.equal(row.subject.length, 2000);
  assert.equal(row.description.length, 2000);
});

test('two devices that import the same file end up with it once', async () => {
  setClock('2026-12-20T10:00:00Z');
  const server = newServer();
  const [phone, laptop] = [await family(server, 'phone'), await family(server, 'laptop')];
  const items = [move('2026-12-01', -150, 'Bar'), move('2026-12-01', -150, 'Bar'), move('2026-12-02', -3000, 'Lidl')];
  assert.equal((await phone.db.addRows('transactions', rowsFor(items))).length, 3);
  assert.equal((await laptop.db.addRows('transactions', rowsFor(items))).length, 3);
  for (const device of [phone, laptop, phone]) await device.sync.syncNow();
  for (const device of [phone, laptop]) {
    assert.equal((await device.db.getLive('transactions')).length, 3);
    assert.deepEqual(await device.db.unsettledCounts(), { pending: 0, refused: 0 });
  }
});

test('one that is here by now is left as it is', async () => {
  setClock('2026-12-20T10:00:00Z');
  const phone = await family(newServer(), 'phone');
  const [bar, lidl] = rowsFor([move('2026-12-01', -150, 'Bar'), move('2026-12-02', -3000, 'Lidl')]);
  await phone.db.putLocal('transactions', { ...bar, subject: 'Corrected' });
  assert.deepEqual(await phone.db.addRows('transactions', [bar, lidl]), [lidl.id]);
  assert.equal((await phone.db.getById('transactions', bar.id)).subject, 'Corrected');
});

test('taken back, they are gone everywhere; imported again, they are back', async () => {
  setClock('2026-12-20T10:00:00Z');
  const server = newServer();
  const [phone, laptop] = [await family(server, 'phone'), await family(server, 'laptop')];
  const rows = rowsFor([move('2026-12-01', -150, 'Bar'), move('2026-12-02', -3000, 'Lidl')]);
  const added = await phone.db.addRows('transactions', rows);
  await phone.sync.syncNow();
  await laptop.sync.syncNow();
  assert.equal(await phone.db.deleteRows('transactions', [...added, 'never'], 'phone'), 2);
  assert.equal(await phone.db.deleteRows('transactions', added, 'phone'), 0);
  await phone.sync.syncNow();
  await laptop.sync.syncNow();
  assert.deepEqual(await laptop.db.getLive('transactions'), []);
  // In the same millisecond, on a clock that stands still.
  assert.equal((await phone.db.addRows('transactions', rows)).length, 2);
  await phone.sync.syncNow();
  await laptop.sync.syncNow();
  assert.equal((await laptop.db.getLive('transactions')).length, 2);
});

test('a read-only device adds and deletes nothing', async () => {
  const guest = await newDevice(newServer(), 'guest', { role: 'viewer' });
  await assert.rejects(guest.db.addRows('transactions', rowsFor([move('2026-12-01', -1, 'x')])));
  await assert.rejects(guest.db.deleteRows('transactions', ['x'], 'guest'));
  assert.deepEqual(await guest.db.getAll('transactions'), []);
});

test('what is in another budget is not touched', async () => {
  const phone = await family(newServer(), 'phone');
  const rows = rowsFor([move('2026-12-01', -100, 'x')]);
  const added = await phone.db.addRows('transactions', rows);
  const home = (await phone.db.activeBudget()).key;
  const other = await phone.db.addBudget({
    remote_uid: 'other', remote_id: 'other', name: 'Other', base_url: 'http://other', token: 't', role: 'editor',
  });
  globalThis.location = { reload() {} };
  await phone.db.setActiveBudget(other.key);
  await phone.reopen();
  assert.equal(await phone.db.deleteRows('transactions', added, 'phone'), 0);
  await phone.db.setActiveBudget(home);
  await phone.reopen();
  assert.equal((await phone.db.getLive('transactions')).length, 1);
});

test('hundreds of them take one transaction', async () => {
  const phone = await family(newServer(), 'phone');
  const items = Array.from({ length: 800 }, (_, i) => move('2026-12-01', -i - 1, 'x'));
  phone.profile.workDone();
  assert.equal((await phone.db.addRows('transactions', rowsFor(items))).length, 800);
  assert.equal(phone.profile.workDone().writes, 1);
});
