// Verifies the two names a change to the app has to carry with it.
//
// CACHE, in webapp/sw.js, is what tells a phone that there is something new. The
// build derives it from the files, so it moves by itself; a change under webapp/
// that kept the old name was made by hand, works on the machine it was made on
// and never reaches a device, with no error anywhere to say so.
//
// APP_VERSION, in app/src/core/config.js, is what Settings shows. It has to be the release
// at the top of CHANGELOG.md, or somebody reporting a problem names a version
// that is not the one they have.
//
//   node tools/check-version.mjs              # the versions agree
//   node tools/check-version.mjs origin/dev   # and CACHE moved, if it had to

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SERVICE_WORKER = 'webapp/sw.js';
const CONFIG = 'app/src/core/config.js';

const git = (...args) => execFileSync('git', args, {
  cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
}).trim();

const read = (path) => readFile(join(ROOT, path), 'utf8');

function find(text, pattern, what) {
  const found = text.match(pattern);
  if (!found) throw new Error(`could not find ${what}`);
  return found[1];
}

const cacheIn = (source, where) => find(
  source, /^const CACHE = '([^']+)';/m, `CACHE in ${where}`);

const problems = [];

async function checkVersion() {
  const app = find(await read(CONFIG),
    /^export const APP_VERSION = '([^']+)';/m, `APP_VERSION in ${CONFIG}`);
  const log = find(await read('CHANGELOG.md'), /^## (\d+\.\d+\.\d+)\b/m,
    'a release in CHANGELOG.md');
  if (app !== log) {
    problems.push(`APP_VERSION is ${app}, and the newest release in `
      + `CHANGELOG.md is ${log}`);
  }
  return app;
}

// Compared with where this work left the base, so that what others merged there
// since is not taken for a change of ours. The name is compared with the one the
// base has *now*: the second of two branches to be merged has to be built
// again on top of the first.
async function checkCache(base) {
  const start = git('merge-base', base, 'HEAD');
  const changed = [
    ...git('diff', '--name-only', start, '--', 'webapp').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'webapp')
      .split('\n'),
  ].filter(Boolean);
  const cache = cacheIn(await read(SERVICE_WORKER), SERVICE_WORKER);
  if (!changed.length) return `${cache}, nothing changed in webapp/`;

  const before = cacheIn(git('show', `${base}:${SERVICE_WORKER}`),
    `${SERVICE_WORKER} at ${base}`);
  if (cache === before) {
    problems.push(`CACHE is still '${cache}', and ${changed.length} file(s) `
      + `in webapp/ changed: ${changed.slice(0, 5).join(', ')}`
      + `${changed.length > 5 ? ', …' : ''}`);
  }
  return `${before} -> ${cache}`;
}

function exists(ref) {
  try {
    git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

const base = process.argv[2];
let version;
let cache;
try {
  version = await checkVersion();
  if (!base) cache = 'CACHE not compared: no branch given';
  // What a push replaced is given as a commit. A new branch replaced nothing,
  // and a rewritten one replaced something that is not here to compare with.
  else if (/^0+$/.test(base)) cache = 'CACHE not compared: new branch';
  else if (!exists(base) && /^[0-9a-f]{40}$/.test(base)) {
    cache = 'CACHE not compared: the history was rewritten';
  } else if (!exists(base)) throw new Error(`there is no '${base}' here`);
  else cache = await checkCache(base);
} catch (error) {
  problems.push(error.message);
}

if (problems.length) {
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('\ncheck-version: FAILED. See "The build" and "Releasing" '
    + 'in CONTRIBUTING.md.');
  process.exit(1);
}
console.log(`check-version: ok (${version}; ${cache})`);
