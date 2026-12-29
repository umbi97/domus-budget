// Day and month in the order the date fields next to them use.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { regionalLocale } = await import('../../app/src/core/i18n.js');

const firstOfNovember = (code, wanted) => new Intl.DateTimeFormat(
  regionalLocale(code, wanted), { day: '2-digit', month: '2-digit', year: 'numeric' },
).format(new Date(2026, 10, 1));

const DAY_FIRST = '01/11/2026';
const MONTH_FIRST = '11/01/2026';

test('an Italian browser writes the day first in English too', () => {
  // What Edge and Chrome send on an Italian Windows, and an older Chrome.
  for (const wanted of [
    ['it', 'it-IT', 'en', 'en-GB', 'en-US'], ['it-IT', 'it', 'en-US', 'en'], ['it'],
  ]) {
    assert.equal(firstOfNovember('en', wanted), DAY_FIRST, wanted.join());
    assert.equal(firstOfNovember('it', wanted), DAY_FIRST, wanted.join());
  }
});

test('an American browser writes the month first', () => {
  assert.equal(firstOfNovember('en', ['en-US', 'en']), MONTH_FIRST);
  assert.equal(firstOfNovember('en', ['en', 'it']), MONTH_FIRST);
  assert.equal(firstOfNovember('en', ['es-US', 'en-GB']), MONTH_FIRST);
  assert.equal(firstOfNovember('it', ['en-US', 'it']), DAY_FIRST);
});

test('the region a browser asks for is the one it gets', () => {
  assert.equal(regionalLocale('en', ['en-GB', 'en']), 'en-GB');
  assert.equal(regionalLocale('en', ['de', 'en-US', 'en-IE']), 'en-IE');
  assert.equal(regionalLocale('it', ['de-CH', 'it-CH']), 'it-CH');
  assert.equal(regionalLocale('en', []), 'en-US');
});
