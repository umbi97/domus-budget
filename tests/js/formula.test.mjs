// The amount field. CONTRIBUTING.md singles this out as the thing to check by
// hand in both languages after any change; these are those checks, automated.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { parseAmount, pressKey } = await import('../../app/src/core/formula.js');

test('plain numbers become integer cents', () => {
  assert.equal(parseAmount('12'), 1200);
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(parseAmount(' 7 '), 700);
});

test('both decimal spellings agree, in either locale', () => {
  // The rule that matters: with both marks present the rightmost is the
  // decimal point, so these two spellings of the same amount must not differ.
  assert.equal(parseAmount('1,234.56'), 123456);
  assert.equal(parseAmount('1.234,56'), 123456);
  assert.equal(parseAmount('1,234.56'), parseAmount('1.234,56'));
});

// These run under the setup's en-GB locale, where '.' is the decimal mark.
// Only this group depends on that; everything else above is locale-independent.
test('a single mark is read by role, then by shape', () => {
  // The locale's own decimal mark is always a decimal point, even when the
  // digits after it would also pass for a group of three.
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount('1.234'), 123);

  // The other mark has no fixed role, so its shape decides: exactly three
  // digits in every group after it is grouping, anything else is a decimal
  // spelled the continental way.
  assert.equal(parseAmount('1,234'), 123400);
  assert.equal(parseAmount('12,50'), 1250);
});

test('arithmetic, with precedence and parentheses', () => {
  assert.equal(parseAmount('12.5+3.2'), 1570);
  assert.equal(parseAmount('2+3*4'), 1400);
  assert.equal(parseAmount('(2+3)*4'), 2000);
  assert.equal(parseAmount('10-2.5'), 750);
  assert.equal(parseAmount('10/4'), 250);
  assert.equal(parseAmount('-5+8'), 300);
});

test('the × and ÷ symbols work like * and /', () => {
  assert.equal(parseAmount('3×4'), 1200);
  assert.equal(parseAmount('12÷4'), 300);
});

test('rounding lands on whole cents', () => {
  assert.equal(parseAmount('10/3'), 333);
  assert.equal(parseAmount('0.005'), 1); // half-up, never a fractional cent
  assert.equal(Number.isInteger(parseAmount('100/7')), true);
});

test('invalid input is rejected rather than guessed at', () => {
  for (const bad of ['', '   ', 'abc', '1+', '(1+2', '1++2', '1..2', '*3',
                     '1,2,3.4.5', 'drop table']) {
    assert.equal(parseAmount(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('division by zero is not an amount', () => {
  assert.equal(parseAmount('1/0'), null);
});

// --- the pad ----------------------------------------------------------------

const pressed = (keys, from = '') => [...keys].reduce(
  (text, key) => pressKey(text, key === '<' ? 'delete' : key), from);

test('keys write what they say', () => {
  assert.equal(pressed('12.50+3*2'), '12.50+3*2');
  assert.equal(pressed('125<<'), '1');
  assert.equal(pressed('<'), '');
});

test('a key that would spoil the figure does nothing', () => {
  assert.equal(pressed('1.2.5'), '1.25');
  assert.equal(pressed('1.234'), '1.23');
  // Each figure in a sum has cents of its own.
  assert.equal(pressed('1.23+4.56'), '1.23+4.56');
  assert.equal(pressed('*5'), '5');
  assert.equal(pressed('.5'), '0.5');
  assert.equal(pressed('3+.5'), '3+0.5');
});

test('a second sign takes the place of the first', () => {
  assert.equal(pressed('12+*'), '12*');
  assert.equal(pressed('-'), '-');
  assert.equal(pressed('-+'), '');
});

test('whatever the pad writes, short of a sign at the end, is an amount', () => {
  for (const keys of ['7', '7.', '0.05', '12.50+3', '9/4', '-5+20']) {
    assert.notEqual(parseAmount(pressed(keys)), null, keys);
  }
});
