// What the ledger shows as a file for a spreadsheet, in the way of each language.

import test from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, newServer } from './household.mjs';
import { prefs } from './setup.mjs';
import { readXlsx } from '../../app/src/core/xlsx.js';
import { guessLayout, openFile, readItems } from '../../app/src/core/statement.js';

// The language is read once, when the app opens.
const open = async (lang) => {
  prefs.set('lang', lang);
  const device = await newDevice(newServer(`export-${lang}`), `export-${lang}`);
  prefs.delete('lang');
  return device.exports;
};
const { ledgerCsv: english, ledgerXlsx } = await open('en');
const { ledgerCsv: italian } = await open('it');

const USERS = [{ id: 'anna', name: 'Anna' }, { id: 'bruno', name: 'Bruno' }];

const entry = (more) => ({
  id: 'x', date: '2026-12-03', direction: 'expense', amount_cents: 12345,
  subject: 'Market', description: '', category: 'Home', subcategory: 'Food',
  shares: [{ user_id: 'anna', share_cents: 6173 }, { user_id: 'bruno', share_cents: 6172 }],
  ...more,
});

const lines = (text) => {
  assert.equal(text[0], '\ufeff', 'without the mark Excel reads the accents wrong');
  assert.ok(text.endsWith('\r\n'));
  return text.slice(1, -2).split('\r\n');
};

test('the ledger in English: commas, and a point before the cents', () => {
  assert.deepEqual(lines(english('transaction', [
    entry(),
    entry({ direction: 'income', amount_cents: 150000, subject: 'Salary, December',
      category: 'Work', subcategory: 'Salary', shares: [{ user_id: 'bruno', share_cents: 150000 }] }),
  ], USERS)), [
    'Date,Kind,Amount,Subject,Description,Category,Subcategory,Anna’s part,Bruno’s part',
    '2026-12-03,Expense,-123.45,Market,,Home,Food,-61.73,-61.72',
    '2026-12-03,Income,1500.00,"Salary, December",,Work,Salary,,1500.00',
  ]);
});

test('the ledger in Italian: semicolons, and a comma before the cents', () => {
  const [head, row] = lines(italian('transaction', [entry({ subject: 'Caffè; bar' })], USERS));
  assert.match(head, /^Data;Tipo;Importo;.*;Parte di Anna;Parte di Bruno$/);
  assert.equal(row, '2026-12-03;Uscita;-123,45;"Caffè; bar";;Home;Food;-61,73;-61,72');
});

test('a refund is above zero, so that the column adds up to the balance', () => {
  const rows = [entry(), entry({ amount_cents: -2345,
    shares: [{ user_id: 'anna', share_cents: -2345 }] })];
  const [, spent, back] = lines(english('transaction', rows, USERS)).map((line) => line.split(','));
  assert.deepEqual([spent[1], spent[2]], ['Expense', '-123.45']);
  assert.deepEqual([back[1], back[2], back[7], back[8]], ['Refund', '23.45', '23.45', '']);
});

test('nothing is below zero by nothing', () => {
  const [, row] = lines(english('transaction', [entry({ amount_cents: 0,
    shares: [{ user_id: 'anna', share_cents: 0 }] })], USERS));
  assert.ok(!row.includes(',-0'), row);
});

test('the parts of who was removed have a column only where there are any', () => {
  const rows = [entry(), entry({ amount_cents: 300, shares: [
    { user_id: 'anna', share_cents: 100 }, { user_id: 'carla', share_cents: 120 }, { user_id: 'dino', share_cents: 80 }] })];
  const [head, first, second] = lines(english('transaction', rows, USERS));
  assert.match(head, /,Anna’s part,Bruno’s part,Part of people removed$/);
  assert.match(first, /,-61\.73,-61\.72,$/);
  assert.match(second, /,-1\.00,,-2\.00$/);
});

test('invoices and contracts have the columns of their own', () => {
  assert.deepEqual(lines(english('invoice', [
    { number: 7, year: 2026, issue_date: '2026-11-30', payment_date: null, amount_cents: 99900,
      subject: 'ACME', notes: null, invoice_type: 'electronic', user_id: 'anna' },
    { number: 6, year: 2026, issue_date: '2026-10-31', payment_date: '2026-11-15', amount_cents: 100,
      subject: 'ACME', notes: 'late', invoice_type: 'manual', user_id: 'nobody' },
  ], USERS)).slice(1), [
    '7,2026,2026-11-30,,999.00,ACME,,Electronic,Anna',
    '6,2026,2026-10-31,2026-11-15,1.00,ACME,late,Manual,',
  ]);
  assert.deepEqual(lines(italian('contract', [
    { payment_date: '2026-12-01', amount_cents: 45000, contractor: 'Studio', notes: 'n', user_id: 'bruno' },
  ], USERS)).slice(1), ['2026-12-01;450,00;Studio;n;Bruno']);
});

test('a workbook holds the same, with amounts and days as what they are', async () => {
  const rows = [
    entry({ subject: '=1+1 & <b>"Caffè"</b>\u0007', description: 'two\nlines' }),
    entry({ date: '1899-12-31', amount_cents: 0, shares: [], category: '' }),
    ...Array.from({ length: 300 }, (_, i) => entry({ amount_cents: -i })),
  ];
  const [sheet] = await readXlsx(await ledgerXlsx('transaction', rows, USERS));
  assert.equal(sheet.length, 303);
  assert.deepEqual(sheet[0], ['Date', 'Kind', 'Amount', 'Subject', 'Description', 'Category', 'Subcategory',
    'Anna’s part', 'Bruno’s part']);
  assert.deepEqual(sheet[1], ['2026-12-03', 'Expense', -123.45, '=1+1 & <b>"Caffè"</b>', 'two\nlines', 'Home', 'Food',
    -61.73, -61.72]);
  // Before the days Excel knows, a day is a text. Empty cells are left out.
  assert.deepEqual([...sheet[2]].map((cell) => cell ?? ''), ['1899-12-31', 'Expense', 0, 'Market', '', '', 'Food']);
  assert.deepEqual([sheet[302][1], sheet[302][2]], ['Refund', 2.99]);
  const [invoices] = await readXlsx(await ledgerXlsx('invoice', [
    { number: 7, year: 2026, issue_date: '2026-11-30', payment_date: null, amount_cents: 99900,
      subject: 'ACME', notes: null, invoice_type: 'electronic', user_id: 'anna' }], USERS));
  assert.deepEqual([...invoices[1]].map((cell) => cell ?? ''),
    [7, 2026, '2026-11-30', '', 999, 'ACME', '', 'Electronic', 'Anna']);
});

test('a browser that cannot pack a file writes it as it is', async () => {
  const { CompressionStream: packs } = globalThis;
  const rows = [entry(), entry({ date: '1899-12-31' })];
  const packed = await ledgerXlsx('transaction', rows, USERS);
  globalThis.CompressionStream = undefined;
  try {
    const plain = await ledgerXlsx('transaction', rows, USERS);
    assert.ok(plain.length > packed.length);
    // Excel does not know these days, and would show another.
    assert.ok(Buffer.from(plain).includes('>1899-12-31<'));
    assert.deepEqual(await readXlsx(plain), await readXlsx(packed));
  } finally {
    globalThis.CompressionStream = packs;
  }
});

test('what another budget exported can be imported, in either language', async () => {
  const rows = [
    entry({ subject: '=1+1', description: 'two\nlines' }),
    entry({ date: '2026-12-13', direction: 'income', amount_cents: 1, subject: 'Bank', shares: [] }),
    entry({ date: '2026-12-21', amount_cents: -9900, subject: 'Shop "A"' }),
  ];
  for (const write of [english, italian]) {
    const table = await openFile(new TextEncoder().encode(write('transaction', rows, USERS)));
    const items = readItems(table, guessLayout(table));
    assert.deepEqual(items.map(({ day, cents, name, problem }) => [day, cents, name, problem]), [
      ['2026-12-03', -12345, '=1+1', ''],
      ['2026-12-13', 1, 'Bank', ''],
      ['2026-12-21', 9900, 'Shop "A"', ''],
    ]);
  }
});
