// Verifies that every catalogue carries the same keys as the English one,
// and that plural entries agree on their forms.
//
// A missing key is not fatal at runtime — t() falls back to English and warns
// — but it ships a half-translated screen, which is worse than an obviously
// untranslated one. Catch it here instead.
//
//   node tools/check-i18n.mjs

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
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

if (failed) {
  console.error('\ncheck-i18n: FAILED.');
  process.exit(1);
}
console.log(
  `check-i18n: ok (${referenceKeys.length} keys × ${files.length} languages)`,
);
