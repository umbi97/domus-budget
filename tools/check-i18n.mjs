// Verifies that every catalogue carries the same keys as the English one, that
// plural entries agree on their forms, that no text was written directly in the
// code instead of in a catalogue, and that the code and the catalogue name the
// same keys.
//
// A missing key is not fatal at runtime — t() falls back to English and warns
// — but it ships a half-translated screen, which is worse than an obviously
// untranslated one. Text left in the code is the same thing from the other
// side: it shows in one language whatever the reader chose. Catch both here.
//
// Reading the code takes the compiler the build uses: run `npm ci` in app/ once.
//
//   node tools/check-i18n.mjs

import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const APP = join(ROOT, 'app');
const I18N = join(APP, 'src', 'i18n');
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
// listed here: names the browser, HTTP and Excel's files define, fonts, and the
// languages, which are each called what their own speakers call them.
const NOT_TEXT = new Set([
  'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete',
  'End', 'Enter', 'Escape', 'Home', 'Alt', 'Digit',
  'Authorization', 'Bearer', 'Content-Type', 'Retry-After', 'VersionError',
  'AbortError', 'InvalidStateError',
  'IntersectionObserver', 'Relationship', 'Target', 'English', 'Italiano',
]);

const looksLikeText = (literal) => literal
  .replace(/<[^>]*(>|$)/g, ' ')          // markup around a value
  .replace(/[\w:]+="[^"]*("|$)/g, ' ')   // and where a value cuts it in two
  .split(/[\s,;:.()"'+]+/)
  .some((word) => /^\p{Lu}\p{Ll}{2,}/u.test(word) && !NOT_TEXT.has(word));

// TypeScript reads both the plain JavaScript and the screens, and it is there
// already: the build needs it. Its tree says what is a string and what is text
// between two tags, which a pattern would have to guess.
const ts = createRequire(join(APP, 'package.json'))('typescript');

const TEXT_KINDS = new Set([
  ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail, ts.SyntaxKind.JsxText,
]);

const used = new Set();      // keys written out in the code
const prefixes = new Set();  // the start of the ones put together: `role.${x}`

function readSource(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const at = (node) => file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (TEXT_KINDS.has(node.kind)) {
      if (looksLikeText(node.text)) {
        console.error(`  ${relative(ROOT, path)}:${at(node)}: text in the code: `
          + `'${node.text.trim().slice(0, 60)}'`);
        failed = true;
      }
      if (node.kind === ts.SyntaxKind.TemplateHead) prefixes.add(node.text);
      else used.add(node.text);
    }
    // A key that does not exist shows its own name on screen, in every language.
    if (ts.isCallExpression(node) && node.expression.getText() === 't') {
      const [key] = node.arguments;
      if (key && ts.isStringLiteral(key) && !(key.text in reference)) {
        console.error(`  ${relative(ROOT, path)}:${at(node)}: no text for the key `
          + `'${key.text}'`);
        failed = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
}

const SOURCES = join(APP, 'src');
for (const name of await readdir(SOURCES, { recursive: true })) {
  if (!/\.(js|tsx?)$/.test(name) || /^i18n[\\/]/.test(name)) continue;
  const path = join(SOURCES, name);
  readSource(path, await readFile(path, 'utf8'));
}

// The other way round: text nobody shows any more still gets translated.
for (const key of referenceKeys) {
  if (used.has(key)) continue;
  if ([...prefixes].some((start) => start.includes('.') && key.startsWith(start))) continue;
  console.error(`  ${REFERENCE}: nothing uses the key '${key}'`);
  failed = true;
}

if (failed) {
  console.error('\ncheck-i18n: FAILED.');
  process.exit(1);
}
console.log(
  `check-i18n: ok (${referenceKeys.length} keys × ${files.length} languages)`,
);
