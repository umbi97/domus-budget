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
 * their fingers know rather than what the app is set to. The rules:
 *
 *  - The locale's decimal mark, when present, settles the question: it is
 *    the decimal point and every other separator is grouping.
 *  - Otherwise the separator present is doing one of two jobs. One
 *    occurrence followed by exactly three digits is grouping ("1,234");
 *    anything else is a decimal spelled the other way round ("12,50").
 *
 * That last rule is what keeps "1,234.56" from becoming 123456 — the bug
 * this replaces, which was silent: a hundredfold error with no complaint.
 */
function normalizeNumber(raw) {
  if (raw.includes(decimalSeparator)) {
    return raw.split(groupSeparator).join('').split(decimalSeparator).join('.');
  }
  const other = decimalSeparator === '.' ? ',' : '.';
  const parts = raw.split(other);
  if (parts.length === 1) return raw;
  const grouped = parts.slice(1).every((part) => /^\d{3}$/.test(part));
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

// Returns integer cents, or null if the expression is invalid.
export function parseAmount(input) {
  if (!input || !input.trim()) return null;
  const tokens = tokenize(input);
  if (!tokens || tokens.length === 0) return null;
  const value = parse(tokens);
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

// Cents -> the string the amount input should be prefilled with, spelled the
// way this locale spells it (no grouping: it is an editable field).
export function formatAmountInput(cents) {
  return String((cents || 0) / 100).replace('.', decimalSeparator);
}
