// Translation and locale primitives.
//
// `t()` is synchronous by construction — every view builds its DOM
// synchronously through el()/field(), so a catalogue that had to be fetched
// would mean rewriting all of them. Both catalogues are therefore static
// imports; two of them cost a few kilobytes and buy that simplicity.
//
// The language is a *device* preference, not budget data: it lives in
// localStorage, not IndexedDB. That is deliberate on two counts — it must be
// readable synchronously, before the first paint and before the Intl
// formatters below are built, and it must be changeable on a read-only
// budget, where putLocal() refuses every write.

import en from '../i18n/en.js';
import it from '../i18n/it.js';

const CATALOGUES = { en, it };
export const FALLBACK_LANG = 'en';

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'it', label: 'Italiano' },
];

// Currencies offered in Settings. Any ISO 4217 code Intl knows would work;
// this is a short list of common ones, not a limit of the formatter.
export const CURRENCIES = [
  'EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'CAD',
  'AUD', 'NZD', 'JPY', 'BRL', 'INR',
];

const LANG_KEY = 'lang';
const CURRENCY_KEY = 'currency';

// localStorage throws in a few hardened privacy configurations. A missing
// preference is not worth breaking the app over: fall back to the defaults.
function readPref(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch { /* preference is not persisted; the session still honours it */ }
}

// English is the default, but a browser that plainly asks for Italian gets
// Italian. Only until the user chooses: from then on the stored value wins
// and the browser is not consulted again.
function detectLang() {
  const wanted = navigator.languages || [navigator.language || ''];
  for (const tag of wanted) {
    const base = String(tag).toLowerCase().split('-')[0];
    if (CATALOGUES[base]) return base;
  }
  return FALLBACK_LANG;
}

const stored = readPref(LANG_KEY);
const lang = CATALOGUES[stored] ? stored : detectLang();

// The region the app's language is written the way of, out of the languages the
// browser asks for, in its order.
//
// What rides on it is the order of day and month. The date fields are drawn by
// the browser in its own first language, whatever the app is set to, and the
// app has to agree with them: an Italian browser with the app in English writes
// 01/11/2026 in a field, and 11/01/2026 beside it is another day. Such a browser
// does list English too, further down and often as plain "en", which means the
// American order. So a language that is not the first one only counts when it
// names a region, and the American one only when the browser is American.
export function regionalLocale(code, wanted) {
  const tags = wanted.filter(Boolean).map(String);
  const first = tags[0] || 'en-US';
  const speaks = (tag) => tag.toLowerCase().split('-')[0] === code;
  const american = (tag) => /-us$/i.test(tag);
  if (speaks(first)) return first;
  if (code === 'en' && american(first)) return 'en-US';
  return tags.find((tag) => speaks(tag) && tag.includes('-') && !american(tag))
    || { en: 'en-GB', it: 'it-IT' }[code];
}

const locale = regionalLocale(lang,
  navigator.languages || [navigator.language]);
const currency = readPref(CURRENCY_KEY) || 'EUR';
const catalogue = CATALOGUES[lang];
const plurals = new Intl.PluralRules(locale);

export function getLanguage() { return lang; }
export function getLocale() { return locale; }
export function getCurrency() { return currency; }

// Both formatters and <html lang> are set up once, at load. Rebuilding them
// live would mean re-rendering every open sheet and chart for no gain, so a
// preference change reloads instead — the same move the app already makes
// when the active budget or the role changes.
export function setLanguage(code) {
  if (!CATALOGUES[code] || code === lang) return;
  writePref(LANG_KEY, code);
  location.reload();
}

export function setCurrency(code) {
  if (!code || code === currency) return;
  writePref(CURRENCY_KEY, code);
  location.reload();
}

// `{name}` placeholders. Values are inserted as text by the caller (every
// call site sets textContent, never innerHTML), so no escaping happens here.
function interpolate(template, params) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, key) => (
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : whole
  ));
}

/**
 * Translate `key`, interpolating `params`.
 *
 * An entry may be a string, or a plural object keyed by Intl.PluralRules
 * categories ({ one, other, ... }) selected with `params.count`.
 *
 * A missing key returns the key itself and warns. Returning '' instead would
 * turn a typo into an invisible blank label; this way a gap is obvious both
 * on screen and in the console.
 */
export function t(key, params) {
  let entry = catalogue[key];
  if (entry === undefined && lang !== FALLBACK_LANG) {
    entry = CATALOGUES[FALLBACK_LANG][key];
    if (entry !== undefined) console.warn(`i18n: '${key}' missing in '${lang}'`);
  }
  if (entry === undefined) {
    console.warn(`i18n: unknown key '${key}'`);
    return key;
  }
  if (typeof entry === 'object') {
    const count = params?.count;
    const form = entry[plurals.select(Number(count) || 0)] ?? entry.other;
    return interpolate(form ?? key, params);
  }
  return interpolate(entry, params);
}

// --- locale primitives -------------------------------------------------
// Derived from Intl rather than hardcoded per language: asking the formatter
// is the only way that stays correct for locales nobody here anticipated.

export const decimalSeparator = new Intl.NumberFormat(locale)
  .formatToParts(1.1).find((part) => part.type === 'decimal')?.value || '.';

export const groupSeparator = new Intl.NumberFormat(locale)
  .formatToParts(11111).find((part) => part.type === 'group')?.value || ',';

export const currencySymbol = new Intl.NumberFormat(locale, {
  style: 'currency', currency, maximumFractionDigits: 0,
}).formatToParts(0).find((part) => part.type === 'currency')?.value || currency;
