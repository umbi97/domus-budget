// What a bank's file says. The layouts are those of real banks, cut down to a few
// lines; the names, the numbers and the amounts are made up.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { workbook, zip } from './workbook.mjs';

const {
  decimalOf, guessLayout, isComplete, MAX_ROWS, openFile, orderOf, readCents, readDay, readItems,
} = await import('../../app/src/core/statement.js');
const { readCsv, textOf, writeCsv } = await import('../../app/src/core/csv.js');

const bytes = (text) => new TextEncoder().encode(text);
// The euro sign is left out: Node 22 gets that one wrong, and no browser does.
const latin = (text) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));

// The whole way: the file, how it says it is read, and the movements in it.
async function reading(file, change = {}) {
  const table = await openFile(typeof file === 'string' ? bytes(file) : file);
  const layout = { ...guessLayout(table), ...change };
  const titles = Object.fromEntries(['day', 'amount', 'other', 'name', 'details'].map((key) => (
    [key, table.columns.find((one) => one.index === layout[key])?.title ?? null])));
  return { table, layout, titles, items: readItems(table, layout) };
}
const said = (items) => items.map((one) => [one.day, one.cents, one.name, one.details]);

const refuses = (file, reason) => assert.rejects(
  openFile(typeof file === 'string' ? bytes(file) : file), (error) => error.reason === reason, reason);

// --- one cell ----------------------------------------------------------------

test('a day, however it is written', () => {
  for (const text of ['2026-12-03', '2026/12/3', '20261203', '03/12/2026', '3.12.26', '03-12-2026',
    '3 dic 2026', '03-Dec-26', '3 dicembre 2026', 'Dec 3, 2026', '2026-12-03T10:15:00Z',
    '2026-12-03 10:15:09', '03/12/2026 10.15', ' 03/12/2026 ', '2026-12-03T10:15:00.123+01:00']) {
    assert.equal(readDay(text), '2026-12-03', text);
  }
  assert.equal(readDay('12/03/2026', 'mdy'), '2026-12-03');
  assert.equal(readDay('28 mag 2026'), '2026-05-28');
  for (const text of ['', '31/02/2026', '03/13/2026', '12,50', '2026', '12.50', '1.234.567',
    '03/12/2026 ESSELUNGA', '12 rossi 2026', '99999999', undefined, 12.5]) {
    assert.equal(readDay(text), null, String(text));
  }
});

test('an amount, however it is written', () => {
  const comma = [['-12,50', -1250], ['1.234,56', 123456], ['+1.234,5', 123450], ['\u221212,50 \u20ac', -1250],
    ['(12,50)', -1250], ['12,50-', -1250], ['EUR 12,50', 1250], ['-EUR 12,50', -1250], ['1 234,56', 123456],
    ['1\u00a0234,56', 123456], [',50', 50], ['12', 1200], ["1'234,50", 123450], ['1.234', 123400], ['-0,00', 0]];
  for (const [text, cents] of comma) assert.ok(Object.is(readCents(text, ','), cents), text);
  assert.equal(readCents('1,234.56', '.'), 123456);
  assert.equal(readCents('$12.5', '.'), 1250);
  assert.equal(readCents(-12.35, '.'), -1235);
  assert.equal(readCents(1.1 + 2.2, ','), 330);
  for (const text of ['', '-', 'abc', '12,50,1', '1.23,50', '12/12', 'TRN12345', '01.12.2026', 'IT60X054',
    '99999999999,99', undefined]) {
    assert.equal(readCents(text, ','), null, String(text));
  }
});

test('amounts in a column agree on what stands before the cents', () => {
  assert.equal(decimalOf(['1.234', '12,50']), ',');
  assert.equal(decimalOf(['1,234', '12.50']), '.');
  assert.equal(decimalOf(['1.234.567']), ',');
  assert.equal(decimalOf(['1234.567']), '.');
  // Nothing says: as in the language of the app, English here.
  assert.equal(decimalOf(['1.234', 5, '', undefined]), '.');
});

test('one day past the twelfth settles which is the month', () => {
  assert.deepEqual(orderOf(['03/04/2026', '13/04/2026']), { order: 'dmy', sure: true });
  assert.deepEqual(orderOf(['03/04/2026', '04/13/2026']), { order: 'mdy', sure: true });
  assert.deepEqual(orderOf(['03/04/2026', '05/04/2026']), { order: 'dmy', sure: false });
  // Nothing to be unsure about.
  assert.deepEqual(orderOf(['2026-04-03', '3 apr 2026']), { order: 'dmy', sure: true });
});

// --- text files ---------------------------------------------------------------

test('cells in quotes hold anything, and other quotes are only quotes', () => {
  assert.deepEqual(readCsv('a;"b;c";"say ""hi"""\r\n"two\nlines";x;\n\n;;\n', ';'),
    [['a', 'b;c', 'say "hi"'], ['two\nlines', 'x', '']]);
  assert.deepEqual(readCsv('Bar "da Gino";5\n"never closed;6\nc;7', ';'),
    [['Bar "da Gino"', '5'], ['"never closed', '6'], ['c', '7']]);
  assert.deepEqual(readCsv('sep=,\na,b', ','), [['a', 'b']]);
});

test('accents survive, whoever wrote the file', () => {
  const text = 'Caffè €';
  assert.equal(textOf(bytes(text)), text);
  assert.equal(textOf(latin('Caffè')), 'Caffè');
  assert.equal(textOf(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)])), text);
  assert.equal(textOf(new Uint8Array(Buffer.from(`\ufeff${text}`, 'utf16le'))), text);
  assert.equal(textOf(new Uint8Array(Buffer.from(`\ufeff${text}`, 'utf16le').swap16())), text);
});

test('what is written can be read again, and is never a formula', () => {
  const rows = [['Name', 'Amount'], ['=HYPERLINK("x")', '-12.50'], ['a, "b"\nc', '+3'], ['-discount', '@me'], [' =1+1', '\t@x']];
  const file = writeCsv(rows, ',');
  assert.ok(file.startsWith('\ufeffName,Amount\r\n'));
  assert.ok(file.includes(`"'=HYPERLINK(""x"")",-12.50`));
  assert.ok(file.includes(`'-discount,'@me`));
  assert.ok(file.includes(`' =1+1,'\t@x`));
  assert.deepEqual(readCsv(textOf(bytes(file)), ','), rows);
});

// --- banks ----------------------------------------------------------------------

test('a table after the lines about the account, money out and in apart', async () => {
  const { titles, layout, items } = await reading(latin(`Conto Corrente: 0123456;;;;;
Periodo Dal: 01/11/2026 Al: 30/11/2026;;;;;
Saldo Iniziale;1.000,00;;;;
Risultati Ricerca;;;;;
Data;Entrate;Uscite;Descrizione;Descrizione_Completa;Stato
30/11/2026;;-12,50;Pagamento Visa Debit;CAFFÈ ROMA Carta N. ***** 123 Data operazione 28/11/26;Contabilizzato
27/11/2026;1.850,00;;Stipendio;ACME SPA stipendio novembre;Contabilizzato
02/11/2026;;-1.234,00;Bonifico SEPA;Affitto;Contabilizzato
Totale;1.850,00;-1.246,50;;;
`));
  assert.deepEqual(titles, {
    day: 'Data', amount: 'Uscite', other: 'Entrate', name: 'Descrizione_Completa', details: 'Descrizione',
  });
  assert.equal(layout.how, 'two');
  assert.deepEqual(said(items), [
    ['2026-11-30', -1250, 'CAFFÈ ROMA Carta N. ***** 123 Data operazione 28/11/26', 'Pagamento Visa Debit'],
    ['2026-11-27', 185000, 'ACME SPA stipendio novembre', 'Stipendio'],
    ['2026-11-02', -123400, 'Affitto', 'Bonifico SEPA'],
    // 1850.00 less 1246.50: an amount without a day is shown, and cannot be added.
    ['', 60350, 'Totale', ''],
  ]);
  assert.deepEqual(items.map((one) => one.problem), ['', '', '', 'day']);
});

test('one column with a minus, two dates and a balance', async () => {
  const { titles, items } = await reading(`Data Registrazione;Data valuta;Descrizione;Importo (EUR);Saldo
14.12.2026;13.12.2026;PAGAMENTO POS DEL 13.12.2026 CARTA *1234 ESSELUNGA;-1.045,30;954,70
15.12.2026;15.12.2026;ACCREDITO COMPETENZE;1.500;2.454,70
`);
  assert.deepEqual(titles, {
    day: 'Data Registrazione', amount: 'Importo (EUR)', other: null, name: 'Descrizione', details: null,
  });
  assert.deepEqual(items.map((one) => [one.day, one.cents]), [['2026-12-14', -104530], ['2026-12-15', 150000]]);
});

test('money out written without a minus, in a column of its own', async () => {
  const { titles, layout, items } = await reading(`Data Contabile\tData Valuta\tAddebiti\tAccrediti\tDescrizione operazioni
03/12/2026\t03/12/2026\t25,00\t\tPrelievo
02/12/2026\t02/12/2026\t\t100,00\tVersamento
`);
  assert.equal(layout.how, 'two');
  assert.equal(titles.day, 'Data Contabile');
  assert.equal(titles.name, 'Descrizione operazioni');
  assert.deepEqual(items.map((one) => one.cents), [-2500, 10000]);
});

test('commas between the cells, and a card payment that was called off', async () => {
  const { titles, items } = await reading(`Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-12-01 10:00:00,2026-12-02 09:00:00,Lidl,-1234.50,0.00,EUR,COMPLETED,500.00
TOPUP,Current,2026-12-03 10:00:00,2026-12-03 10:00:01,Top-up by *1234,50.00,0.00,EUR,COMPLETED,550.00
CARD_PAYMENT,Current,2026-12-04 10:00:00,,Hotel,-80.00,0.00,EUR,REVERTED,
EXCHANGE,Current,2026-12-05 10:00:00,2026-12-05 10:00:00,Shop,-7.00,0.00,USD,COMPLETED,1.00
`);
  assert.deepEqual(titles, {
    day: 'Completed Date', amount: 'Amount', other: null, name: 'Description', details: null,
  });
  assert.deepEqual(items.map((one) => [one.day, one.cents, one.name, one.currency, one.problem]), [
    ['2026-12-02', -123450, 'Lidl', 'EUR', ''], ['2026-12-03', 5000, 'Top-up by *1234', 'EUR', ''],
    ['', -8000, 'Hotel', 'EUR', 'day'], ['2026-12-05', -700, 'Shop', 'USD', ''],
  ]);
});

test('who was paid and why, and an amount abroad that is not the one', async () => {
  const { titles, items } = await reading(`"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"
2026-12-01,2026-12-01,"Rossi, Mario",IT60X0542811101000000123456,Debit Transfer,"Rent, December",Main,-700.00,,,
2026-12-02,2026-12-02,Tokyo Shop,,Presentment,,Main,-10.00,1600.00,JPY,160.0
`);
  assert.deepEqual(titles, {
    day: 'Booking Date', amount: 'Amount (EUR)', other: null, name: 'Partner Name', details: 'Payment Reference',
  });
  assert.deepEqual(items.map((one) => [one.cents, one.name, one.details, one.currency]), [
    [-70000, 'Rossi, Mario', 'Rent, December', ''], [-1000, 'Tokyo Shop', '', '']]);
});

test('a card statement counts what was spent, and a minus is money back', async () => {
  const card = 'Data;Esercente;Importo\n13/12/2026;Zara;30,00\n14/12/2026;Coop;12,00\n';
  const { layout, items } = await reading(card);
  assert.equal(layout.how, 'flipped');
  assert.deepEqual(items.map((one) => one.cents), [-3000, -1200]);
  const back = await reading(`${card}15/12/2026;Zara;-30,00\n`, { how: 'flipped' });
  assert.deepEqual(back.items.map((one) => one.cents), [-3000, -1200, 3000]);
  // The month before was paid: still a card.
  const paid = await reading(`${card}15/12/2026;Ip;8,00\n16/12/2026;Pagamento;-90,00\n`);
  assert.deepEqual(paid.items.map((one) => one.cents), [-3000, -1200, -800, 9000]);
  // Two that came in and one that went out are an account all the same.
  assert.equal((await reading(`${card}15/12/2026;Ip;-8,00\n`)).layout.how, 'signed');
});

test('a letter can say which way it went', async () => {
  const { layout, titles, items } = await reading(
    'Data;D/A;Importo;Causale\n13/12/2026;D;30,00;Bolletta\n14/12/2026;A;12,00;Rimborso\n15/12/2026;D;1,00;Bollo\n');
  assert.equal(layout.how, 'marked');
  assert.equal(titles.other, 'D/A');
  assert.deepEqual(items.map((one) => one.cents), [-3000, 1200, -100]);
  const signs = await reading('Date,Sign,Amount,Text\n2026-12-13,-,30.00,a\n2026-12-14,+,12.00,b\n');
  assert.deepEqual(signs.items.map((one) => one.cents), [-3000, 1200]);
});

test('without titles the columns are known by what is in them', async () => {
  const { table, layout, items } = await reading('2026-12-13,Lidl,-30.00\n2026-12-14,Aldi,-12.00\n2026-12-15,Pay,900.00\n');
  assert.equal(table.signature, '3');
  assert.deepEqual(table.columns.map((one) => [one.title, one.sample]),
    [['', '2026-12-13'], ['', 'Lidl'], ['', '-30.00']]);
  assert.ok(isComplete(layout));
  assert.deepEqual(said(items)[2], ['2026-12-15', 90000, 'Pay', '']);
});

test('titles printed again on every page are not movements', async () => {
  const page = 'Data;Descrizione;Importo\n';
  const { items } = await reading(`${page}13/12/2026;a;-1,00\n14/12/2026;b;-2,00\n\n${page}15/12/2026;c;-3,00\n`);
  assert.deepEqual(items.map((one) => one.name), ['a', 'b', 'c']);
});

test('what this app writes, it reads', async () => {
  const { titles, items } = await reading(writeCsv([
    ['Date', 'Kind', 'Amount', 'Subject', 'Description', 'Category', 'Subcategory', 'Anna’s part'],
    ['2026-12-13', 'Expense', '-30.00', 'Lidl', 'food', 'Food', 'Groceries', '-15.00'],
    ['2026-12-14', 'Income', '1000.00', 'Acme', 'pay', 'Income', 'Salary', '1000.00'],
  ], ','));
  assert.deepEqual([titles.name, titles.details, titles.amount], ['Subject', 'Description', 'Amount']);
  assert.deepEqual(said(items), [['2026-12-13', -3000, 'Lidl', 'food'], ['2026-12-14', 100000, 'Acme', 'pay']]);
});

test('files made the same way are known by it, whatever is above the table', async () => {
  const of = async (text) => (await openFile(bytes(text))).signature;
  const one = await of('Conto 1;;\nData;Descrizione;Importo\n13/12/2026;a;-1,00\n');
  assert.equal(one, await of('Data;DESCRIZIONE;Importo\n14/01/2027;b;5,00\n15/01/2027;c;6,00\n'));
  assert.notEqual(one, await of('Data;Importo;Descrizione\n14/01/2027;5,00;b\n'));
});

test('the last word is with whoever knows the file', async () => {
  const text = 'When;A;B;C\n01/02/2026;5.00;x;y\n03/02/2026;6.00;z;w\n';
  const { layout, items } = await reading(text, { order: 'mdy', how: 'signed', name: 3, details: 2 });
  assert.ok(isComplete(layout));
  assert.deepEqual(said(items), [['2026-01-02', 500, 'y', 'x'], ['2026-03-02', 600, 'w', 'z']]);
  assert.ok(!isComplete({ ...layout, how: 'two', other: -1 }));
  assert.ok(!isComplete({ ...layout, how: 'two', other: layout.amount }));
  assert.ok(!isComplete({ ...layout, name: -1 }));
});

// --- workbooks ------------------------------------------------------------------

// 46357 is 1 December 2026: 46022 was the first day of the year, and 335 later.
const DECEMBER = 46357;
const day = (n, style = 1) => ({ value: DECEMBER + n - 1, style });
const BOOK = [
  { name: 'Cover', rows: [['Bank & Co'], ['Statement', 'of', 'December']] },
  { name: 'Moves', rows: [
    ['Conto', '', '1234'], [], ['Data', 'Operazione', 'Dettagli', 'Valuta', 'Importo'],
    [day(1), 'Esselunga', 'Carta <1234>', 'EUR', { value: -45.3, style: 3 }],
    [day(2, 2), 'Stipendio', '', 'EUR', 1850],
    [{ value: DECEMBER + 2.75, style: 1 }, 'Bar', '', 'EUR', -1.1],
  ] },
  { name: 'Old', state: 'hidden', rows: Array.from({ length: 9 }, (_, i) => [day(i + 1), 'x', '', '', -1]) },
];
const MOVES = [['2026-12-01', -4530, 'Esselunga', 'Carta <1234>'],
  ['2026-12-02', 185000, 'Stipendio', ''], ['2026-12-03', -110, 'Bar', '']];

test('a workbook: the sheet with the movements, dates as dates', async () => {
  const { titles, items } = await reading(workbook(BOOK));
  assert.deepEqual(titles, {
    day: 'Data', amount: 'Importo', other: null, name: 'Operazione', details: 'Dettagli',
  });
  assert.deepEqual(said(items), MOVES);
});

test('the same, as other programs write it', async () => {
  for (const how of [{ inline: true }, { method: 0 }, { prefix: 'x:' }]) {
    assert.deepEqual(said((await reading(workbook(BOOK, how))).items), MOVES, JSON.stringify(how));
  }
  // Four years and a day later: that is how far apart the two ways of counting are.
  const mac = await reading(workbook(BOOK, { since1904: true }));
  assert.equal(mac.items[0].day, '2030-12-02');
});

// --- what is not one -------------------------------------------------------------

test('a file nothing can be read from says why', async () => {
  await refuses('hello', 'noEntries');
  await refuses('a;b\nc;d\n', 'noEntries');
  await refuses('', 'noEntries');
  await refuses('%PDF-1.7 ...', 'notTable');
  await refuses('<html><table><tr><td>1</td></tr></table></html>', 'oldExcel');
  await refuses(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), 'oldExcel');
  await refuses(zip({ 'readme.txt': 'hello' }), 'notTable');
  // As wide as a sheet with a column for each day of a month.
  const wide = (value) => [value, ...Array(29).fill('')];
  const { items: far, layout: { amount } } = await reading(workbook([{ rows: [
    [...wide('Data'), 'Importo', 'Descrizione'], [...wide('01/12/2026'), -3, 'Bar'], [...wide('02/12/2026'), -4, 'Ip']] }]));
  assert.equal(amount, 30);
  assert.deepEqual(far.map((one) => [one.day, one.cents, one.name]), [['2026-12-01', -300, 'Bar'], ['2026-12-02', -400, 'Ip']]);
  await refuses(workbook([{ rows: [['only', 'words']] }]), 'noEntries');
  const book = workbook(BOOK);
  await refuses(book.slice(0, book.length - 200), 'damaged');
  const broken = book.slice();
  broken.fill(0xff, 60, 400);
  await refuses(broken, 'damaged');
  const line = '13/12/2026;a;-1,00\n';
  assert.equal((await openFile(bytes(line.repeat(MAX_ROWS)))).rows.length, MAX_ROWS);
  await refuses(line.repeat(MAX_ROWS + 1), 'tooLarge');
  await refuses(zip({ 'xl/workbook.xml': ' '.repeat(65 * 1024 * 1024) }), 'tooLarge');
});

test('a browser that cannot unpack a file says so', async () => {
  const real = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  try {
    await refuses(workbook(BOOK), 'browser');
  } finally {
    globalThis.DecompressionStream = real;
  }
});
