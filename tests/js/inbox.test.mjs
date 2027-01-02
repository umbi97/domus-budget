// The payments waiting on a device: none is lost, none comes back, none is added
// twice, with the server there or not.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { cases } = JSON.parse(await readFile(new URL('../notice-cases.json', import.meta.url), 'utf8'));
const {
  decide, empty, MOST_TOLD, noticesIn, putOff, received, restored, toTell, undo,
} = await import('../../app/src/core/inbox.js');
const { paymentsIn } = await import('../../app/src/core/notice.js');

const paid = (id, shop, minute = '10', more = '') => ({
  id, at: `2026-12-29T13:${minute}:05Z`,
  text: `29 dic 2026, 14:${minute}\nCard payment\n\n12,50 EUR card XX1234 c/o ${shop} 29/12/26 14:${minute} .${more}`,
});
const BAR = paid('a', 'BAR');
const BAR_AGAIN = paid('b', 'BAR', '10', ' Info <tel>800000</tel>');
const SHOP = paid('c', 'SHOP', '20');

const about = { budget: 'home', own: 'EUR', here: () => false };
const hears = (inbox, waiting, over = {}) => received(
  inbox, { waiting, heard_at: '2026-12-29T13:30:00Z' }, over.told ?? toTell(inbox), { ...about, ...over });
const payments = (inbox) => paymentsIn(inbox.waiting, 'home', 'EUR');
const shops = (inbox) => payments(inbox).map((one) => one.shop);

/** A server as server/inbox.py is: what it was told is gone. */
function server(...notices) {
  let waiting = notices;
  return {
    brings(...more) { waiting = [...waiting, ...more]; },
    ids: () => waiting.map((one) => one.id),
    exchange(inbox, over) {
      const told = toTell(inbox);
      waiting = waiting.filter((one) => !told.includes(one.id));
      return hears(inbox, waiting, { ...over, told });
    },
  };
}

test('what arrives waits, and waits only once', () => {
  let inbox = hears(empty(), [BAR, SHOP]);
  assert.deepEqual(shops(inbox), ['BAR', 'SHOP']);
  assert.equal(inbox.heard, '2026-12-29T13:30:00Z');
  inbox = hears(inbox, [BAR, SHOP]);
  assert.equal(inbox.waiting.length, 2);
});

test('a decision reaches the server, and until then it does not come back', () => {
  const home = server(BAR, SHOP);
  let inbox = home.exchange(empty());
  inbox = decide(inbox, payments(inbox)[0]);
  assert.deepEqual(shops(inbox), ['SHOP']);
  // The one on its way when somebody decided knows nothing of it.
  inbox = hears(inbox, [BAR, SHOP], { told: [] });
  assert.deepEqual(shops(inbox), ['SHOP']);
  assert.deepEqual(toTell(inbox), ['a']);
  inbox = home.exchange(inbox);
  assert.deepEqual([shops(inbox), toTell(inbox), home.ids()], [['SHOP'], [], ['c']]);
});

test('the bank tells it again after it was decided, and nobody is asked again', () => {
  const home = server(BAR);
  let inbox = home.exchange(empty());
  inbox = home.exchange(decide(inbox, payments(inbox)[0]));
  home.brings(BAR_AGAIN);
  inbox = home.exchange(inbox);
  assert.deepEqual(shops(inbox), []);
  inbox = home.exchange(inbox);
  assert.deepEqual(home.ids(), [], 'and the server can forget it too');
});

test('deciding about a payment decides about every notification of it', () => {
  let inbox = hears(empty(), [BAR, SHOP, BAR_AGAIN]);
  assert.deepEqual(shops(inbox), ['BAR', 'SHOP']);
  inbox = decide(inbox, payments(inbox)[0]);
  assert.deepEqual(toTell(inbox), ['a', 'b']);
});

test('one that is in the ledger already is not asked about', () => {
  const [{ id }] = payments(hears(empty(), [BAR]));
  const inbox = hears(empty(), [BAR, SHOP], { here: (one) => one === id });
  assert.deepEqual([shops(inbox), toTell(inbox)], [['SHOP'], ['a']]);
  // Added by somebody else while it was waiting here.
  const waited = hears(hears(empty(), [BAR, SHOP]), [BAR, SHOP], { here: (one) => one === id });
  assert.deepEqual(shops(waited), ['SHOP']);
});

test('one with nothing in it is never shown', () => {
  const blank = { id: 'x', at: '2026-12-29T13:10:05Z', text: '29 dic 2026, 14:10\n\n' };
  const inbox = hears(empty(), [blank]);
  assert.deepEqual([inbox.waiting, toTell(inbox)], [[], ['x']]);
});

test('"Don’t add" can be taken back, also after the server was told', () => {
  const home = server(BAR, SHOP);
  const before = home.exchange(empty());
  const [payment] = payments(before);
  const at = decide(before, payment);
  assert.deepEqual(undo(at, payment, before), before);

  let inbox = undo(home.exchange(at), payment, before);
  assert.deepEqual(shops(inbox), ['BAR', 'SHOP']);
  inbox = home.exchange(inbox);
  assert.deepEqual(shops(inbox), ['BAR', 'SHOP'], 'the server no longer has it, and it waits here');
  assert.equal(home.exchange(decide(inbox, payment)).waiting.length, 1);
});

test('what is put off stays put off, and keeps its place', () => {
  let inbox = hears(empty(), [BAR, SHOP]);
  inbox = hears(putOff(inbox, payments(inbox)[0]), [BAR, SHOP, BAR_AGAIN]);
  assert.deepEqual(payments(inbox).map((one) => one.later), [true, false]);
});

test('a server that has lost its list takes nothing away from here', () => {
  const inbox = hears(hears(empty(), [BAR]), []);
  assert.deepEqual(shops(inbox), ['BAR']);
  assert.equal(received(inbox, { waiting: [], heard_at: null }, [], about).heard, inbox.heard);
});

test('a great many decisions go a part at a time', () => {
  const decided = Array.from({ length: MOST_TOLD + 5 }, (_, i) => `n${i}`);
  const inbox = { ...empty(), decided };
  assert.equal(toTell(inbox).length, MOST_TOLD);
  assert.equal(toTell(hears(inbox, [])).length, 5);
});

test('what was kept by another version is let go', () => {
  const inbox = { ...empty(), key: 'k', waiting: [BAR] };
  assert.deepEqual(restored(structuredClone(inbox)), inbox);
  for (const other of [null, undefined, {}, { ...inbox, version: 99 }]) assert.deepEqual(restored(other), empty());
});

/* --- from the file of the shortcut, with the server out of reach ------------- */

const NOW = '2027-01-02T00:20:00Z';
const fromFile = (inbox, notices, over) => (
  received(inbox, { waiting: notices, heard_at: null }, [], { ...about, ...over }));
const KEPT = [BAR, SHOP].map((one) => `${one.text}\n=====\n`).join('');

test('the payments in the file have the ids the server gives them', async () => {
  for (const { what, text, payments: expected } of cases) {
    assert.deepEqual(await noticesIn(text, NOW), expected.map((one) => ({ ...one, at: NOW })), what);
  }
});

test('another file is refused, and nothing of it is kept', async () => {
  for (const text of ['', 'my password', 'Date;Amount\n02/01/27;-12,50\n', 'a == b\n== c']) {
    assert.equal(await noticesIn(text, NOW), null, text);
  }
});

test('taken from the file, and then sent: it is asked about once', async () => {
  const kept = await noticesIn(KEPT, NOW);
  const home = server();
  let inbox = home.exchange(empty());
  inbox = fromFile(inbox, kept);
  assert.deepEqual(shops(inbox), ['BAR', 'SHOP']);
  assert.equal(inbox.heard, '2026-12-29T13:30:00Z', 'the file says nothing of when the server was reached');
  assert.deepEqual(fromFile(inbox, kept), inbox, 'nor does choosing it twice do anything');
  inbox = putOff(inbox, payments(inbox)[1]);
  home.brings(...kept);
  inbox = home.exchange(inbox);
  assert.deepEqual(payments(inbox).map((one) => [one.shop, one.notices.length, one.later]), [['BAR', 1, false], ['SHOP', 1, true]]);
});

test('sent, and then taken from the file: it is asked about once', async () => {
  const kept = await noticesIn(KEPT, NOW);
  const inbox = server(...kept).exchange(empty());
  assert.deepEqual(fromFile(inbox, kept), inbox);
  const decided = decide(inbox, payments(inbox)[0]);
  assert.deepEqual(shops(fromFile(decided, kept)), ['SHOP']);
});

test('decided with the server out of reach, it does not come back with it', async () => {
  // One that is read in full, and one with nothing in it to tell it by.
  const kept = await noticesIn(`${BAR.text}\n=====\nno shop, 3,00 EUR\n=====\n`, NOW);
  const home = server();
  const before = fromFile(empty(), kept);
  let inbox = before;
  for (const one of payments(before)) inbox = decide(inbox, one);
  // The server hears of the decisions first, and has nothing they are about.
  inbox = home.exchange(inbox);
  home.brings(...kept);
  inbox = home.exchange(inbox);
  assert.deepEqual(inbox.waiting, []);
  home.exchange(inbox);
  assert.deepEqual(home.ids(), [], 'and the server can forget them');
  assert.deepEqual(fromFile(inbox, kept).waiting, [], 'the file is still there, and changes nothing');

  const [first] = payments(before);
  assert.deepEqual(shops(undo(inbox, first, before)), ['BAR']);
});

test('one that is in the ledger already is not taken from the file', async () => {
  const kept = await noticesIn(KEPT, NOW);
  const [{ id }] = payments(fromFile(empty(), kept));
  assert.deepEqual(shops(fromFile(empty(), kept, { here: (one) => one === id })), ['SHOP']);
});
