// Quantities and unit prices, as integers.
//
// Money here is integer cents and never a float. Investments add two figures
// that are not money and are not whole either: how much of an asset is held,
// and what one unit of it is worth. Both are scaled integers, for the same
// reason amounts are:
//
//   quantity_micro          units x 1e6   — 6 decimals, enough for fractional
//                                           ETF shares and crypto holdings
//   unit_price_micro_cents  cents x 1e6   — 8 decimals of a currency unit, so
//                                           a token worth 0.000034 stays 3400
//                                           instead of rounding to nothing
//
// The one product that matters — quantity x price -> value in cents — is
// computed with BigInt. A thousand units at a hundred each is already 1e17,
// past Number.MAX_SAFE_INTEGER: in doubles that quietly stops being exact, and
// a portfolio total that drifts by a cent per position is a bug nobody can
// find by looking at it.

import { decimalSeparator, getLocale, getCurrency } from './i18n.js';
import { normalizeNumber } from './formula.js';

export const QUANTITY_DECIMALS = 6;
// cents x 1e6 is 1e8 of a currency unit: the two scales meet here.
export const PRICE_DECIMALS = 8;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
// 1e6 (quantity) x 1e6 (price) — what the product has to be divided by.
const VALUE_SCALE = 1000000000000n;

// --- parsing ---------------------------------------------------------------

/**
 * A decimal as typed -> an integer scaled by 10**decimals, rounded half-up.
 * Returns null for anything malformed, and for anything negative.
 *
 * The digits are moved by string surgery rather than multiplied by a power of
 * ten: `0.07 * 1e8` is 7000000.000000001, and Math.round covers that up only
 * until the day it does not.
 *
 * Negative is refused rather than accepted: a sale is a `kind`, not a sign, and
 * neither a holding nor a price has a meaning below zero. The server refuses
 * them too, so the field may as well say so while the person is still looking.
 */
function scaledInteger(raw, decimals) {
  if (raw == null) return null;
  const text = String(raw).trim().replace(/\s+/g, '');
  if (!text || text.startsWith('-')) return null;
  const normalized = normalizeNumber(text.startsWith('+') ? text.slice(1) : text);
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null;

  const [whole, fraction = ''] = normalized.split('.');
  // One digit past the last one kept decides the rounding, then it is dropped.
  const padded = (fraction + '0'.repeat(decimals + 1)).slice(0, decimals + 1);
  const value = BigInt((whole || '0') + padded.slice(0, decimals))
    + (Number(padded[decimals]) >= 5 ? 1n : 0n);
  // Past this the figure cannot survive a round trip through a JSON number.
  return value > MAX_SAFE ? null : Number(value);
}

// "12,5" -> 12500000. Reads both decimal spellings, like the amount field.
export function parseQuantity(input) {
  return scaledInteger(input, QUANTITY_DECIMALS);
}

// "98,7654" -> 9876540000 (micro-cents).
export function parseUnitPrice(input) {
  return scaledInteger(input, PRICE_DECIMALS);
}

// --- derived values --------------------------------------------------------

// Half-up division of two BigInts, on magnitudes, so a value exactly on the
// half cent moves away from zero in both directions.
function divideRound(numerator, denominator) {
  if (denominator === 0n) return null;
  const negative = (numerator < 0n) !== (denominator < 0n);
  const num = numerator < 0n ? -numerator : numerator;
  const den = denominator < 0n ? -denominator : denominator;
  const rounded = (num * 2n + den) / (den * 2n);
  return Number(negative ? -rounded : rounded);
}

// What a holding is worth, in cents. The whole reason this module exists.
export function valueCents(quantityMicro, unitPriceMicroCents) {
  const q = BigInt(Math.trunc(quantityMicro || 0));
  const p = BigInt(Math.trunc(unitPriceMicroCents || 0));
  return divideRound(q * p, VALUE_SCALE);
}

// A proportional slice of an amount in cents: cents x part / whole, rounded
// half-up and exact whatever the magnitudes. Selling a third of a holding has
// to take a third of what it cost, and `cents * part` on its own is 1e9 x 1e15.
export function proportionCents(cents, part, whole) {
  if (!whole) return 0;
  return divideRound(
    BigInt(Math.trunc(cents || 0)) * BigInt(Math.trunc(part || 0)),
    BigInt(Math.trunc(whole)),
  );
}

// The unit price an operation was actually done at, from the cash it moved.
// Derived, never stored: a third figure to keep in step with the other two is
// a third figure that can disagree with them.
export function unitPriceMicroCents(netCents, quantityMicro) {
  if (!quantityMicro) return null;
  return divideRound(
    BigInt(Math.trunc(netCents || 0)) * VALUE_SCALE,
    BigInt(Math.trunc(quantityMicro)),
  );
}

// --- formatting ------------------------------------------------------------

// Built once, at load, like the formatters in util.js: neither the language nor
// the currency can change without a reload, so there is nothing to invalidate.
const quantityFmt = new Intl.NumberFormat(getLocale(), {
  maximumFractionDigits: QUANTITY_DECIMALS,
  useGrouping: 'always',
});
const unitPriceFmtIn = (currency, decimals) => new Intl.NumberFormat(getLocale(), {
  style: 'currency',
  currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: decimals,
  useGrouping: 'always',
});
// More decimals than money gets elsewhere. A unit price of 0.0034 is a real
// price, and 0.00 on screen would make the app look broken; so below one it has
// as many as a price can hold. Above, four: 139.6390365 is harder to read, and
// the field it is edited in still has all of it.
const WHOLE = 1e8;
const unitPriceFmt = unitPriceFmtIn(getCurrency(), 4);
const smallPriceFmt = unitPriceFmtIn(getCurrency(), PRICE_DECIMALS);

// Display only, so dividing into a double is fine here — nothing reads these
// back. The editable spellings below are the ones that have to be exact.
export function formatQuantity(micro) {
  return quantityFmt.format(Math.trunc(micro || 0) / 1e6);
}

// `currency` is for a price that is not in the budget's own: one a provider has
// just quoted, shown in the currency it was quoted in.
export function formatUnitPrice(microCents, currency) {
  const value = Math.trunc(microCents || 0);
  const small = Math.abs(value) < WHOLE;
  const fmt = currency ? unitPriceFmtIn(currency, small ? PRICE_DECIMALS : 4)
    : small ? smallPriceFmt : unitPriceFmt;
  return fmt.format(value / WHOLE);
}

// Scaled integer -> the string an input should be prefilled with, spelled the
// way this locale spells it: no grouping, trailing zeros dropped, and exact,
// because parseQuantity/parseUnitPrice have to read back what was written.
function scaledToString(value, decimals) {
  const negative = (value || 0) < 0;
  const digits = String(Math.abs(Math.trunc(value || 0)))
    .padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  const text = fraction ? `${whole}${decimalSeparator}${fraction}` : whole;
  return negative ? `-${text}` : text;
}

export function formatQuantityInput(micro) {
  return scaledToString(micro, QUANTITY_DECIMALS);
}

export function formatUnitPriceInput(microCents) {
  return scaledToString(microCents, PRICE_DECIMALS);
}
