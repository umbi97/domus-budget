// Quantities and unit prices. The amount field has formula.test.mjs because
// being wrong there is expensive and invisible; these are the same stakes on
// the two figures a portfolio is built out of.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  parseQuantity, parseUnitPrice, valueCents, unitPriceMicroCents,
  formatQuantityInput, formatUnitPrice, formatUnitPriceInput,
} = await import('../../app/src/core/units.js');

test('both decimal spellings agree, in either locale', () => {
  // The same two rules the amount field follows: with both marks present the
  // rightmost is the decimal point, whatever the app is set to.
  assert.equal(parseQuantity('1,234.5'), 1234500000);
  assert.equal(parseQuantity('1.234,5'), 1234500000);
  assert.equal(parseUnitPrice('1,234.56'), 123456000000);
  assert.equal(parseUnitPrice('1.234,56'), 123456000000);
});

test('a quantity keeps six decimals and no more', () => {
  assert.equal(parseQuantity('12.5'), 12500000);
  assert.equal(parseQuantity('0.000001'), 1);
  assert.equal(parseQuantity('1'), 1000000);
  assert.equal(parseQuantity('.5'), 500000);
  // Seventh decimal rounds half-up, it does not truncate.
  assert.equal(parseQuantity('0.0000005'), 1);
  assert.equal(parseQuantity('0.0000004'), 0);
});

test('a unit price keeps enough decimals for a fraction of a cent', () => {
  assert.equal(parseUnitPrice('98.7654'), 9876540000);
  // Two hundredths of a cent: the case that decides the scale. Rounding this
  // to whole cents would price a holding of a million tokens at nothing.
  assert.equal(parseUnitPrice('0.000034'), 3400);
  assert.equal(parseUnitPrice('0'), 0);
});

test('string surgery, not multiplication', () => {
  // 0.07 * 1e8 is 7000000.000000001 in doubles. Reading the digits across
  // never sees that, which is why parsing does not multiply.
  assert.equal(parseUnitPrice('0.07'), 7000000);
  assert.equal(parseUnitPrice('0.29'), 29000000);
  assert.equal(parseQuantity('0.07'), 70000);
});

test('nothing negative and nothing malformed gets through', () => {
  for (const bad of ['-1', '-0.5', '', '   ', 'abc', '1.2.3', '1..2', '+-1',
    null, undefined, '12,50,25']) {
    assert.equal(parseQuantity(bad), null, `quantity ${JSON.stringify(bad)}`);
    assert.equal(parseUnitPrice(bad), null, `price ${JSON.stringify(bad)}`);
  }
});

test('a leading plus is accepted, whitespace is ignored', () => {
  assert.equal(parseQuantity('+2.5'), 2500000);
  assert.equal(parseQuantity(' 2.5 '), 2500000);
  assert.equal(parseQuantity('2 500'), 2500000000);
});

test('a figure too large to survive JSON is refused, not truncated', () => {
  assert.equal(parseQuantity('99999999999'), null);
  assert.equal(parseUnitPrice('999999999999'), null);
});

test('value is exact past the safe integer range', () => {
  // 1000 units at 100.00 each: the product is 1e17, well past
  // Number.MAX_SAFE_INTEGER. This is the case BigInt is here for.
  const quantity = parseQuantity('1000');
  const price = parseUnitPrice('100');
  assert.equal(quantity * price > Number.MAX_SAFE_INTEGER, true);
  assert.equal(valueCents(quantity, price), 10000000); // 100 000.00
});

test('value rounds half-up, once, at the end', () => {
  // 12.5 units at 98.7654 -> 1234.5675, i.e. 123456.75 cents.
  assert.equal(valueCents(parseQuantity('12.5'), parseUnitPrice('98.7654')),
    123457);
  assert.equal(valueCents(0, parseUnitPrice('98.7654')), 0);
  assert.equal(valueCents(parseQuantity('12.5'), 0), 0);
  // Exactly half a cent moves away from zero.
  assert.equal(valueCents(parseQuantity('0.5'), parseUnitPrice('0.01')), 1);
});

test('a single-unit asset values at its own price', () => {
  // quantity_tracked = 0 assets hold exactly one unit, so the unit price is
  // the whole value and the multiplication has to be a no-op.
  const one = parseQuantity('1');
  for (const spelling of ['0.01', '1', '1234.56', '99999.99']) {
    assert.equal(valueCents(one, parseUnitPrice(spelling)),
      Math.round(Number(spelling) * 100), spelling);
  }
});

test('the unit price of an operation comes back from its cash', () => {
  // 12.5 units for 1234.57 net -> 98.7656 each.
  assert.equal(unitPriceMicroCents(123457, parseQuantity('12.5')), 9876560000);
  // One unit for 100.00: the price is the whole net, in micro-cents.
  assert.equal(unitPriceMicroCents(10000, parseQuantity('1')), 10000000000);
  // And it round-trips back to the cash it came from.
  assert.equal(valueCents(parseQuantity('12.5'),
    unitPriceMicroCents(123457, parseQuantity('12.5'))), 123457);
  // No quantity, no price — a dividend has no unit price to show.
  assert.equal(unitPriceMicroCents(10000, 0), null);
});

test('an editable spelling reads back as the same integer', () => {
  for (const micro of [0, 1, 500000, 1000000, 12500000, 70000, 1234500000]) {
    assert.equal(parseQuantity(formatQuantityInput(micro)), micro, `q ${micro}`);
  }
  for (const cents of [0, 3400, 7000000, 9876540000, 123456000000]) {
    assert.equal(parseUnitPrice(formatUnitPriceInput(cents)), cents,
      `p ${cents}`);
  }
});

test('an editable spelling drops trailing zeros', () => {
  assert.equal(formatQuantityInput(12500000), '12.5');
  assert.equal(formatQuantityInput(1000000), '1');
  assert.equal(formatQuantityInput(0), '0');
  assert.equal(formatQuantityInput(100000), '0.1');
  assert.equal(formatUnitPriceInput(3400), '0.000034');
});

test('a price on screen has the decimals it takes to read it, and no more', () => {
  const shown = (text, currency) => formatUnitPrice(parseUnitPrice(text), currency);
  assert.equal(shown('139.6390365'), '€139.639');
  assert.equal(shown('100'), '€100.00');
  assert.equal(shown('1234.5'), '€1,234.50');
  assert.equal(shown('0.00000285'), '€0.00000285');
  // One quoted in another currency says which.
  assert.match(shown('12.5', 'USD'), /US?\$12\.50/);
});
