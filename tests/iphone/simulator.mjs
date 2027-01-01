// Makes a new simulated iPhone on this Mac, starts it and says which one it is.
//
//   node simulator.mjs
//
// It runs the newest iOS this Mac has. An iPhone 11 where Apple still offers it,
// because it is the oldest one that runs the current iOS; otherwise the first of
// the others.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODELS = ['iPhone 11', 'iPhone 17e', 'iPhone 17', 'iPhone 16e'];

// A new iPhone starts hundreds of services at once. One of GitHub's small Macs
// needs ten minutes for that, and until then the iPhone loses touches and
// swipes. DOMUS uses none of these: messages for developers, notifications from
// Apple, widgets, health, news, photos, Siri, search, shops, the cloud. A name
// that an iOS does not have is passed over.
const NOT_NEEDED = ['diagnosticd', 'apsd', 'chronod', 'healthd', 'healthappd', 'healthrecordsd', 'activitysharingd', 'newsd',
  'assetsd', 'mediaanalysisd', 'photoanalysisd', 'intelligenceplatformd', 'intelligencecontextd', 'modelcatalogd', 'modelmanagerd',
  'siriinferenced', 'siriactionsd', 'siriknowledged', 'suggestd', 'searchd', 'spotlightknowledged', 'biomed', 'amsengagementd',
  'amsaccountsd', 'financed', 'passd', 'cloudd', 'cloudphotod', 'icloudmailagent', 'homed', 'weatherd', 'routined', 'remindd',
  'calaccessd', 'dataaccess.dataaccessd', 'tipsd', 'translationd', 'ScreenTimeAgent', 'UsageTrackingAgent', 'progressd',
  'nanotimekitcompaniond', 'proactiveeventtrackerd'];

const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', maxBuffer: 1e8 }).trim();
const list = (what) => JSON.parse(simctl('list', what, '--json'))[what];

const number = (version) => version.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);
const runtimes = list('runtimes').filter((one) => one.isAvailable && one.platform === 'iOS')
  .sort((a, b) => number(`${b.version}.0.0`.split('.').slice(0, 3).join('.')) - number(`${a.version}.0.0`.split('.').slice(0, 3).join('.')));
const kinds = list('devicetypes');

let made = null;
for (const runtime of runtimes) {
  for (const model of MODELS) {
    const kind = kinds.find((one) => one.name === model);
    if (!kind) continue;
    try {
      made = { id: simctl('create', 'DOMUS', kind.identifier, runtime.identifier), model, ios: runtime.version, root: runtime.runtimeRoot };
      break;
    } catch { /* this iOS does not run on this model */ }
  }
  if (made) break;
}
if (!made) throw new Error(`no iPhone can be made here: ${runtimes.map((one) => one.name).join(', ')}`);

console.log(runtimes.map((one) => one.name).join(', '));
console.log(`${made.model}, iOS ${made.ios}: ${made.id}`);
simctl('boot', made.id);
const services = NOT_NEEDED.map((name) => join(made.root, 'System/Library/LaunchDaemons', `com.apple.${name}.plist`)).filter(existsSync);
simctl('spawn', made.id, 'launchctl', 'unload', '-w', ...services);
console.log(`${services.length} services switched off`);
simctl('bootstatus', made.id, '-b');
// The page about sliding from letter to letter covers the keyboard the first time.
simctl('spawn', made.id, 'defaults', 'write', 'com.apple.keyboard.preferences', 'DidShowContinuousPathIntroduction', '-bool', 'true');
console.log('started');
// The first start of Safari is the slowest: not while somebody waits for it.
simctl('launch', made.id, 'com.apple.mobilesafari');

// The swipe from the edge of the screen: see edge.c.
const edge = join(process.env.RUNNER_TEMP ?? '/tmp', 'edge');
execFileSync('xcrun', ['--sdk', 'iphonesimulator', 'clang', '-mios-simulator-version-min=26.0', fileURLToPath(new URL('edge.c', import.meta.url)), '-Wall', '-framework', 'CoreFoundation', '-o', edge], { stdio: 'inherit' });

const said = { IPHONE: made.id, IPHONE_IS: `${made.model}, iOS ${made.ios}`, EDGE: edge };
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, Object.entries(said).map(([name, value]) => `${name}=${value}\n`).join(''));
else console.log(`\nBefore the tests:\n${Object.entries(said).map(([name, value]) => `export ${name}='${value}'`).join('\n')}`);

// The Mac is quiet once few things wait for its processors, twice in a row. One
// that never gets there is used all the same.
const from = Date.now(); const seen = [];
for (let calm = 0; calm < 2 && Date.now() - from < 10 * 60000;) {
  await new Promise((done) => setTimeout(done, 15000));
  const waiting = loadavg()[0]; seen.push(Math.round(waiting));
  calm = waiting < 40 ? calm + 1 : 0;
}
console.log(`quiet after ${Math.round((Date.now() - from) / 1000)} s: ${seen.join(' ')}`);
