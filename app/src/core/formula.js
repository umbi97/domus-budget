// Safe arithmetic parser for the amount field (no eval).
// Supports + - * / parentheses, × ÷ symbols, and numbers spelled the way the
// active locale spells them.
// parseAmount("12.5+3*2") -> 1850 (integer cents), or null when invalid.

import { decimalSeparator, groupSeparator } from './i18n.js';

const SEPARATORS = new Set([decimalSeparator, groupSeparator, '.', ',']);

function isNumeric(ch) {
  return /[0-9]/.test(ch) || SEPARATORS.has(ch);
}

/**
 * A numeric literal as typed -> a string Number() reads correctly.
 *
 * Both separators are accepted in either role, because people type what
 * their fingers know rather than what the app is set to. Two rules, in
 * order:
 *
 *  1. Both marks present: the rightmost is the decimal point. This holds in
 *     every locale — no notation puts a grouping mark after the decimal one
 *     — so "1,234.56" and "1.234,56" both read as 1234.56 whichever
 *     language the app is in.
 *  2. Only one mark present, so it is doing one of two jobs. If it is the
 *     locale's decimal mark it is a decimal point. Otherwise it is grouping
 *     when every group after it is exactly three digits ("1,234"), and a
 *     decimal spelled the other way round when it is not ("12,50").
 *
 * The old code applied neither and read "1,234.56" as 123456 — a
 * hundredfold error, accepted without a word. Anything genuinely malformed
 * must stay malformed here so Number() rejects it and the field says so.
 *
 * Exported for units.js, which reads quantities and unit prices out of the
 * same kind of field: the two rules have to agree everywhere someone types a
 * number, and there is only one place to keep them right.
 */
export function normalizeNumber(raw) {
  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');

  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    return raw.split(group).join('').split(decimal).join('.');
  }

  const sep = lastDot >= 0 ? '.' : (lastComma >= 0 ? ',' : null);
  if (sep === null) return raw;

  const parts = raw.split(sep);
  if (sep === decimalSeparator) {
    // More than one decimal point is not a number: leave it broken.
    return parts.join('.');
  }
  const grouped = parts.length > 1
    && parts.slice(1).every((part) => /^\d{3}$/.test(part));
  return grouped ? parts.join('') : parts.join('.');
}

function tokenize(input) {
  const src = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if ('+-*/()'.includes(ch)) {
      tokens.push(ch);
      i += 1;
    } else if (isNumeric(ch)) {
      let j = i;
      while (j < src.length && isNumeric(src[j])) j += 1;
      const value = Number(normalizeNumber(src.slice(i, j)));
      if (!Number.isFinite(value)) return null;
      tokens.push(value);
      i = j;
    } else {
      return null;
    }
  }
  return tokens;
}

// Recursive descent: expr := term (('+'|'-') term)*
//                    term := factor (('*'|'/') factor)*
//                    factor := number | '(' expr ')' | '-' factor
function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function factor() {
    const tok = peek();
    if (tok === '-') {
      next();
      const value = factor();
      return value === null ? null : -value;
    }
    if (tok === '(') {
      next();
      const value = expr();
      if (value === null || next() !== ')') return null;
      return value;
    }
    if (typeof tok === 'number') {
      next();
      return tok;
    }
    return null;
  }

  function term() {
    let value = factor();
    while (value !== null && (peek() === '*' || peek() === '/')) {
      const op = next();
      const rhs = factor();
      if (rhs === null) return null;
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  }

  function expr() {
    let value = term();
    while (value !== null && (peek() === '+' || peek() === '-')) {
      const op = next();
      const rhs = term();
      if (rhs === null) return null;
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  const result = expr();
  return pos === tokens.length ? result : null;
}

// Ten billion, less a cent. Far past any household figure, and far enough below
// Number.MAX_SAFE_INTEGER that totals over years of entries stay exact. It is
// here to catch the slip of the finger the server would refuse.
export const MAX_AMOUNT_CENTS = 999999999999;

// Returns integer cents, or null if the expression is invalid or the result is
// past the largest amount an entry can hold.
export function parseAmount(input) {
  const cents = evaluateAmount(input);
  return cents === null || Math.abs(cents) > MAX_AMOUNT_CENTS ? null : cents;
}

// The same without the limit: lets the field tell "too large" from "not a
// formula" when parseAmount says null.
export function evaluateAmount(input) {
  if (!input || !input.trim()) return null;
  const tokens = tokenize(input);
  if (!tokens || tokens.length === 0) return null;
  const value = parse(tokens);
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

// The figure on the pad after one more key. A key that could only make it
// unreadable does nothing: nobody should have to work out why.
export function pressKey(text, key) {
  if (key === 'delete') return text.slice(0, -1);
  if ('+-*/'.includes(key)) {
    // Another sign replaces the one just typed. Only a minus can come first.
    const kept = text.replace(/[+\-*/×÷]$/, '');
    return kept || key === '-' ? kept + key : '';
  }
  const number = text.match(/[\d.,]*$/)[0];
  const [whole, cents] = number.split(decimalSeparator);
  if (key === decimalSeparator) {
    if (cents !== undefined) return text;
    return text + (whole ? key : `0${key}`);
  }
  return cents?.length === 2 ? text : text + key;
}

// Cents -> the string the amount input should be prefilled with, spelled the
// way this locale spells it (no grouping: it is an editable field).
export function formatAmountInput(cents) {
  return String((cents || 0) / 100).replace('.', decimalSeparator);
}
