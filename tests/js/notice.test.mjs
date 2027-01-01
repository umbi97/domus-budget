// What a bank's notification says: an amount, a shop, a day. Every bank, shop,
// person and card here is invented.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  lookAlikes, noteOf, paymentId, paymentsIn, proposal, readNotice,
} = await import('../../app/src/core/notice.js');
const { findings, identify, recall } = await import('../../app/src/core/importing.js');

// As the shortcut writes it: when, title, subtitle, text.
const notice = (body, { told = '29 dic 2026, 14:10', title = 'Card payment', id = 'n1', ...more } = {}) => ({
  id, text: [told, title, '', body].join('\n'), at: '2026-12-29T13:10:05Z', ...more,
});
const read = (body, more, own = 'EUR') => readNotice(notice(body, more), own);
const only = (reading, ...names) => Object.fromEntries(names.map((name) => [name, reading[name]]));

const CARD = 'BANCA segnala: autorizzato pagamento 43,04 EUR\ncarta di debito XX1234 c/o NEGOZIO 0418 CITTA\n29/12/26 14:10.';
const CALL = ' Per info o blocco <tel>800.00.00.00</tel>';

// --- one text ----------------------------------------------------------------------

test('all there is to know about a payment', () => {
  const { said, ...rest } = read(CARD);
  assert.deepEqual(rest, {
    cents: 4304, currency: 'EUR', refund: false, shop: 'NEGOZIO 0418 CITTA', card: '1234',
    day: '2026-12-29', time: '14:10', exact: true,
  });
  assert.match(said, /^Card payment BANCA segnala: .* 29\/12\/26 14:10\.$/);
});

test('on one line, with more after the date, it is the same payment', () => {
  const oneLine = `BANCA segnala: autorizzato pagamento  43,04 EUR carta di debito XX1234 c/o NEGOZIO  0418 CITTA 29/12/26 14:10 .${CALL}`;
  assert.deepEqual({ ...read(oneLine, { title: '' }), said: '' }, { ...read(CARD), said: '' });
  assert.ok(!/[<>]/.test(read(oneLine).said));
});

test('amounts, however they are written', () => {
  const cents = (text) => read(`Pagamento ${text} c/o BAR`).cents;
  for (const [text, wanted] of [
    ['1.234,56 EUR', 123456], ['1,234.56 EUR', 123456], ['EUR 365.00', 36500], ['EUR 1,365.00', 136500],
    ['€ 12,50', 1250], ['12,50€', 1250], ['€12.50', 1250], ['12 EUR', 1200], ['euro 7,5', 750], ['7,50 Euro', 750],
    ["1'234.50 EUR", 123450], ['1.234.567,00 EUR', 123456700],
    // Money has no thousandths, so this is never one euro and a bit.
    ['1.200 EUR', 120000], ['1,200 EUR', 120000],
    ['0,00 EUR', null], ['EUR', null], ['12,50', null], ['999.999.999.999.999,00 EUR', null],
  ]) assert.equal(cents(text), wanted, text);
});

test('the number of the card is not the amount, and neither is the balance', () => {
  for (const text of ['carta 1234 EUR 12,50 c/o BAR', 'carta *1234 12,50 EUR 29/12/26 c/o BAR',
    'Saldo disponibile 1.200,00 EUR dopo 12,50 EUR c/o BAR', 'Available balance: €900.10. You paid €12.50 at BAR',
    'Pagamento 12,50 EUR c/o BAR commissione 0,40 EUR saldo 88,00 EUR']) {
    assert.equal(read(text).cents, 1250, text);
  }
});

test('another currency is said, unless the bank says what it came to', () => {
  assert.deepEqual(only(read('Payment of 12.00 USD at CAFE 29/12/26 14:10'), 'cents', 'currency'), { cents: 1200, currency: 'USD' });
  assert.deepEqual(only(read('Payment of $12.00 (11,05 EUR) at CAFE'), 'cents', 'currency'), { cents: 1105, currency: 'EUR' });
  assert.deepEqual(only(read('Payment of $12.00 (11,05 EUR) at CAFE', {}, 'USD'), 'cents', 'currency'), { cents: 1200, currency: 'USD' });
});

test('the shop ends where something else begins', () => {
  for (const [text, shop] of [
    ['Pagamento di 12,50 EUR presso ALIMENTARI S.R.L. MILANO il 29/12/2026 alle 14:10', 'ALIMENTARI S.R.L. MILANO'],
    ['Hai pagato presso Da Mario per 12,50 EUR', 'Da Mario'],
    ['You paid £12.50 at CORNER SHOP with your debit card ending 1234 on 29/12/2026', 'CORNER SHOP'],
    ['You paid at CORNER SHOP. Available balance £20', 'CORNER SHOP'],
    ['At 14:10 you paid £5 at CAFE', 'CAFE'],
    // A town, and not the English word.
    ['POS 12,50 EUR c/o BAR SPORT AT 29/12/26', 'BAR SPORT AT'],
    ['Pagamento 12,50 EUR BAR SPORT AT 29/12/26', ''],
    ['Pagamento 12,50 EUR', ''],
  ]) assert.equal(read(text).shop, shop, text);
});

test('a refund is told from a payment', () => {
  assert.equal(read('Storno 12,50 EUR c/o BAR').refund, true);
  assert.equal(read('You have been refunded €12.50 by BAR').refund, true);
  assert.equal(read(CARD).refund, false);
});

test('the day is that of the payment, and not that of the notification', () => {
  const late = read(CARD, { told: '3 gen 2027, 18:23' });
  assert.deepEqual(only(late, 'day', 'time'), { day: '2026-12-29', time: '14:10' });
  const before = read('Alle ore 9:05 del 28.12.2026 pagati 3,00 EUR c/o BAR');
  assert.deepEqual(only(before, 'day', 'time'), { day: '2026-12-28', time: '09:05' });
});

test('a day that could be two is the one nearer to the notification', () => {
  const on = (date, told) => read(`Paid €3 at BAR ${date} 10:00`, { told }).day;
  assert.equal(on('03/04/26', '3 Apr 2026 at 10:01'), '2026-04-03');
  assert.equal(on('04/03/26', 'Apr 3, 2026 at 10:01 AM'), '2026-04-03');
  assert.equal(on('2026-04-03', '3 apr 2026, 10:01'), '2026-04-03');
  assert.equal(on('31/02/26', '3 apr 2026, 10:01'), '2026-04-03', 'no such day');
});

test('with no date in it, when it came is the best there is', () => {
  assert.equal(read('Paid €3 at BAR', { told: '27 dic 2026, 23:59' }).day, '2026-12-27');
  const local = new Date('2026-12-29T13:10:05Z').getDate();
  assert.equal(read('Paid €3 at BAR', { told: '' }).day, `2026-12-${local}`);
  assert.equal(read('Paid €3 at BAR', { told: '' }).exact, false);
});

test('an unreadable text is a payment all the same, and an empty one is none', () => {
  const odd = read('Your card was just used. Open the app.');
  assert.deepEqual(only(odd, 'cents', 'shop', 'exact'), { cents: null, shop: '', exact: false });
  assert.match(odd.said, /just used/);
  for (const text of ['', '\n\n', '31 dic 2026, 12:10\n\n\n', '31 Dec 2026 at 12:10', ' . ']) {
    assert.equal(readNotice({ id: 'x', text, at: '2026-12-31T11:10:00Z' }, 'EUR').said, '', JSON.stringify(text));
  }
});

// --- which payment -------------------------------------------------------------------

const idOf = (body, more = {}) => paymentId(read(body, more), more.id ?? 'n1', 'home');

test('told twice, or opened again days later, it is one payment', () => {
  const twice = [notice(CARD), notice(`${CARD}${CALL}`, { id: 'n2', title: '' }),
    notice(CARD, { id: 'n3', told: '3 gen 2027, 18:23' })];
  const payments = paymentsIn(twice, 'home', 'EUR');
  assert.equal(payments.length, 1);
  assert.deepEqual(payments[0].notices, ['n1', 'n2', 'n3']);
  assert.ok(payments[0].id.startsWith('notice-') && !payments[0].id.includes(':'));
});

test('anything different makes it another payment', () => {
  const ids = [CARD, CARD.replace('43,04', '43,05'), CARD.replace('14:10', '14:11'), CARD.replace('CITTA', 'PAESE'),
    CARD.replace('1234', '4321'), CARD.replace('29/12', '28/12'), CARD.replace('pagamento', 'rimborso')].map((text) => idOf(text));
  assert.equal(new Set(ids).size, ids.length);
  assert.notEqual(paymentId(read(CARD), 'n1', 'office'), ids[0], 'a phone can hold two budgets');
});

test('without the time two cannot be told apart, so they stay two', () => {
  const text = 'Paid €3 at BAR on 29/12/26';
  assert.equal(paymentsIn([notice(text), notice(text, { id: 'n2' })], 'home', 'EUR').length, 2);
  assert.equal(idOf(text, { id: 'n2' }), idOf(text, { id: 'n2' }));
});

test('put off once, it stays put off when it is told again', () => {
  const [payment] = paymentsIn([notice(CARD, { later: true }), notice(CARD, { id: 'n2' })], 'home', 'EUR');
  assert.equal(payment.later, true);
});

// --- what it would be in the ledger ----------------------------------------------------

const entry = (id, over = {}) => ({
  id, date: '2026-12-20', direction: 'expense', amount_cents: 1000, subject: 'Supermarket', description: '',
  category: 'Food', subcategory: 'Groceries', updated_at: '2026-12-20T10:00:00Z', ...over,
});
const place = ({ category, subcategory }) => ({ category, subcategory });
const [payment] = paymentsIn([notice(CARD)], 'home', 'EUR');
const propose = (transactions, one = payment) => proposal(one, recall(transactions), place);

test('the name it was given last time comes back, with its category', () => {
  const before = entry('notice-1', { description: noteOf({ shop: 'NEGOZIO 0999 CITTA' }, 'Supermarket') });
  assert.deepEqual(only(propose([before]), 'name', 'category', 'subcategory', 'known', 'kind'), {
    name: 'Supermarket', category: 'Food', subcategory: 'Groceries', known: true, kind: 'expense',
  });
});

test('a new shop is proposed without its number, and filed by nobody', () => {
  const { name, category, known } = propose([]);
  assert.deepEqual([name, category, known], ['NEGOZIO CITTA', '', false]);
  const [odd] = paymentsIn([notice('Your card was used')], 'home', 'EUR');
  assert.deepEqual(only(propose([entry('a')], odd), 'name', 'category', 'kind'), { name: '', category: '', kind: 'expense' });
});

test('a refund goes where the expense was', () => {
  const [back] = paymentsIn([notice(CARD.replace('pagamento', 'rimborso'))], 'home', 'EUR');
  const known = propose([entry('notice-1', { description: 'NEGOZIO 0999 CITTA' })], back);
  assert.deepEqual(only(known, 'kind', 'category'), { kind: 'refund', category: 'Food' });
  assert.equal(propose([], back).kind, 'refund');
});

test('the entry keeps what the bank calls the shop', () => {
  assert.equal(noteOf(payment, 'Supermarket'), 'NEGOZIO 0418 CITTA');
  assert.equal(noteOf({ shop: 'BAR' }, 'BAR'), '');
  assert.equal(noteOf({ shop: 'BAR' }, 'BAR', '12.00 USD'), 'BAR · 12.00 USD');
});

test('one that is there already is pointed out', () => {
  const like = (row) => lookAlikes([payment], { transactions: [row], invoices: [], contracts: [] }, 'EUR').get(payment.id)?.row.id;
  const same = { amount_cents: 4304, date: '2026-12-29' };
  assert.equal(like(entry('typed', same)), 'typed');
  assert.equal(like(entry('typed', { ...same, date: '2026-12-30' })), 'typed');
  assert.equal(like(entry('typed', { ...same, date: '2026-12-27' })), undefined);
  assert.equal(like(entry('rent:2026-12', { ...same, date: '2026-12-25' })), 'rent:2026-12');
  assert.equal(like(entry('import-1', { ...same, date: '2027-01-02' })), 'import-1');
  assert.equal(like(entry('notice-1', same)), undefined, 'another notification is another payment');
  assert.equal(like(entry('typed', { ...same, amount_cents: 4305 })), undefined);
  const [dollars] = paymentsIn([notice(CARD.replace('EUR', 'USD'))], 'home', 'EUR');
  assert.equal(lookAlikes([dollars], { transactions: [entry('typed', same)], invoices: [], contracts: [] }, 'EUR').size, 0);
});

test('the file of the bank, weeks later, finds it in the ledger', () => {
  const row = entry(payment.id, { amount_cents: 4304, date: '2026-12-29', description: 'NEGOZIO 0418 CITTA' });
  const [item] = identify([{
    line: 0, day: '2027-01-02', cents: -4304, name: 'PAGAMENTO CARTA NEGOZIO 0418 CITTA', details: '', currency: '', problem: '',
  }], 'home');
  const found = findings([item], { transactions: [row], invoices: [], contracts: [] });
  assert.equal(found.get(item.id)?.why, 'similar');
});
