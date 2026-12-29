// Verifies that sw.js's SHELL lists exactly the files webapp/ actually ships.
//
// This is the check worth having. The cache is versioned as a set and filled
// atomically: a SHELL that names a file which no longer exists makes addAll
// reject and the whole install fail, and a SHELL missing a module leaves the
// app working online and blank offline — the failure nobody notices until
// they are on a train.
//
// The build writes the list (app/build/service-worker.ts). What this catches is a
// webapp/ changed by hand, or committed with a file missing.
//
//   node tools/check-shell.mjs

import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const WEBAPP = join(ROOT, 'webapp');

// Served but never precached by name: sw.js itself is fetched by the browser,
// and '/' is an alias for index.html.
const NOT_IN_SHELL = new Set(['sw.js']);
const VIRTUAL = new Set(['/']);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else out.push(full);
  }
  return out;
}

const source = await readFile(join(WEBAPP, 'sw.js'), 'utf8');
const block = source.match(/const SHELL = \[([\s\S]*?)\];/);
if (!block) {
  console.error('check-shell: could not find the SHELL array in webapp/sw.js');
  process.exit(1);
}
// Comments first: an apostrophe in prose ("the client's fallback") otherwise
// reads as the start of a path. Either line ending: `.` does not match a \r, so
// on a CRLF checkout the pattern below would find no comment to strip.
const entries = block[1]
  .split(/\r?\n/)
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n');
const listed = new Set(
  [...entries.matchAll(/'([^']+)'/g)].map((m) => m[1]),
);

const onDisk = new Set(
  (await walk(WEBAPP))
    .map((path) => '/' + relative(WEBAPP, path).split(sep).join('/'))
    .filter((path) => !NOT_IN_SHELL.has(path.slice(1))),
);

const missing = [...onDisk].filter((path) => !listed.has(path)).sort();
const stale = [...listed]
  .filter((path) => !VIRTUAL.has(path) && !onDisk.has(path)).sort();

for (const path of missing) console.error(`  missing from SHELL: ${path}`);
for (const path of stale) console.error(`  in SHELL but not on disk: ${path}`);

if (missing.length || stale.length) {
  console.error(
    '\ncheck-shell: FAILED. Build again: cd app && npm run build',
  );
  process.exit(1);
}
console.log(`check-shell: ok (${onDisk.size} files)`);
