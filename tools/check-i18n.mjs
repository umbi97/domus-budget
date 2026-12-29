// Verifies that every catalogue carries the same keys as the English one, that
// plural entries agree on their forms, and that no text was written directly in
// the code instead of in a catalogue.
//
// A missing key is not fatal at runtime — t() falls back to English and warns
// — but it ships a half-translated screen, which is worse than an obviously
// untranslated one. Text left in the code is the same thing from the other
// side: it shows in one language whatever the reader chose. Catch both here.
//
//   node tools/check-i18n.mjs

import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const I18N = join(ROOT, 'webapp', 'i18n');
const REFERENCE = 'en';

async function load(name) {
  const module = await import(pathToFileURL(join(I18N, `${name}.js`)).href);
  return module.default;
}

const files = (await readdir(I18N))
  .filter((name) => /^[a-z]{2}\.js$/.test(name))
  .map((name) => name.replace(/\.js$/, ''));

const reference = await load(REFERENCE);
const referenceKeys = Object.keys(reference);
let failed = false;

for (const lang of files) {
  if (lang === REFERENCE) continue;
  const catalogue = await load(lang);
  const keys = new Set(Object.keys(catalogue));

  for (const key of referenceKeys) {
    if (!keys.has(key)) {
      console.error(`  ${lang}: missing key '${key}'`);
      failed = true;
      continue;
    }
    const a = reference[key];
    const b = catalogue[key];
    // A plural entry on one side and a flat string on the other means one of
    // them silently ignores `count`.
    if ((typeof a === 'object') !== (typeof b === 'object')) {
      console.error(`  ${lang}: '${key}' is plural in one catalogue only`);
      failed = true;
    }
  }
  for (const key of keys) {
    if (!(key in reference)) {
      console.error(`  ${lang}: '${key}' has no counterpart in ${REFERENCE}.js`);
      failed = true;
    }
  }
}

// Help content is checked structurally: same sections, same order.
const helpFiles = (await readdir(I18N)).filter((n) => n.startsWith('help.'));
const helpIds = {};
for (const file of helpFiles) {
  const lang = file.replace(/^help\.|\.js$/g, '');
  const module = await import(pathToFileURL(join(I18N, file)).href);
  helpIds[lang] = module.default.map((section) => section.id).join(',');
}
const helpReference = helpIds[REFERENCE];
for (const [lang, ids] of Object.entries(helpIds)) {
  if (ids !== helpReference) {
    console.error(`  help.${lang}: sections differ from help.${REFERENCE}`);
    failed = true;
  }
}

// Text in the code. Labels start with a capital letter followed by small ones,
// in English and in Italian alike, and nearly nothing else in a string does:
// class names, keys, selectors and SVG paths are all lower case. What does is
// listed here: names the browser and HTTP define, and the languages, which are each
// called what their own speakers call them.
const NOT_TEXT = new Set([
  'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape',
  'Authorization', 'Bearer', 'Content-Type', 'Retry-After', 'VersionError',
  'IntersectionObserver', 'English', 'Italiano',
]);

// The string and template literals of a source file, with the line each starts
// on. Comments are skipped, and so are the expressions inside templates — except
// for the strings inside those, which are literals like any other.
function literals(source) {
  const found = [];
  let line = 1;
  let i = 0;
  let previous = '';   // the last character that meant something
  const step = () => { if (source[i] === '\n') line += 1; i += 1; };

  function string(quote) {
    const start = line;
    let text = '';
    step();
    while (i < source.length && source[i] !== quote) {
      if (source[i] === '\\') { step(); text += ' '; step(); continue; }
      if (quote === '`' && source.startsWith('${', i)) {
        step(); step();
        code('}');
        text += ' ';
        continue;
      }
      text += source[i];
      step();
    }
    step();
    found.push({ line: start, text });
  }

  function code(until) {
    let depth = 0;
    while (i < source.length) {
      const c = source[i];
      if (until && c === until && depth === 0) { step(); return; }
      if (c === '{') depth += 1;
      if (c === '}') depth -= 1;
      if (source.startsWith('//', i)) {
        while (i < source.length && source[i] !== '\n') step();
      } else if (source.startsWith('/*', i)) {
        while (i < source.length && !source.startsWith('*/', i)) step();
        step(); step();
      } else if (c === '/' && !/[\w)\]]/.test(previous)) {
        // A slash where a value is expected opens a regular expression.
        let inClass = false;
        step();
        while (i < source.length && (inClass || source[i] !== '/')) {
          if (source[i] === '[') inClass = true;
          if (source[i] === ']') inClass = false;
          if (source[i] === '\\') step();
          step();
        }
        step();
        previous = ')';
      } else if (c === "'" || c === '"' || c === '`') {
        string(c);
        previous = ')';
      } else {
        if (!/\s/.test(c)) previous = c;
        step();
      }
    }
  }
  code(null);
  return found;
}

const looksLikeText = (literal) => literal
  .replace(/<[^>]*>/g, ' ')              // markup around a value
  .split(/[\s,;:.()"']+/)
  .some((word) => /^\p{Lu}\p{Ll}{2,}/u.test(word) && !NOT_TEXT.has(word));

export function textInCode(source) {
  return literals(source).filter(({ text }) => looksLikeText(text));
}

const JS = join(ROOT, 'webapp', 'js');
for (const name of await readdir(JS, { recursive: true })) {
  if (!name.endsWith('.js')) continue;
  const path = join(JS, name);
  for (const { line, text } of textInCode(await readFile(path, 'utf8'))) {
    console.error(`  ${relative(ROOT, path)}:${line}: text in the code: `
      + `'${text.trim().slice(0, 60)}'`);
    failed = true;
  }
}

if (failed) {
  console.error('\ncheck-i18n: FAILED.');
  process.exit(1);
}
console.log(
  `check-i18n: ok (${referenceKeys.length} keys × ${files.length} languages)`,
);
