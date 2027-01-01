// The simulated iPhone: reads the page as DevTools would, and touches the glass
// as a finger would. Appium does both; this asks it over HTTP.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const APPIUM = 'http://127.0.0.1:4723';
const NATIVE = 'NATIVE_APP';
const SAFARI = 'com.apple.mobilesafari';
const WEB_APP = 'com.apple.webapp';
const LOADED = 'the page was loaded again meanwhile';
const STOPPED = 'the page stopped by itself, and the iPhone loaded it again';
export const SHOTS = process.env.SHOTS ?? 'shots';
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** GitHub's Macs can stand still for more than a minute. Whoever waits counts the
    time in which the iPhone answers: one question never costs more than `most`,
    so that several are always asked after it has come back. */
const patience = (ms, most = Math.min(2000, ms / 5)) => {
  let left = ms; let last = Date.now();
  return () => { const now = Date.now(); left -= Math.min(now - last, most); last = now; return left > 0; };
};

// Not fetch(): the first session can take longer than the five minutes it allows.
const ask = (method, path, body, ms = 240000) => new Promise((done, fail) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  const sent = request(APPIUM + path, { method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }, timeout: ms }, (reply) => {
    const parts = [];
    reply.on('data', (part) => parts.push(part));
    reply.on('end', () => {
      let value;
      try { ({ value } = JSON.parse(Buffer.concat(parts).toString())); } catch { fail(new Error(`${method} ${path}: no answer that can be read`)); return; }
      if (reply.statusCode < 300) done(value);
      else fail(new Error(`${value?.error}: ${value?.message}`.slice(0, 600)));
    });
  });
  sent.on('timeout', () => sent.destroy(new Error(`${method} ${path}: no answer in ${ms / 1000} s`)));
  sent.on('error', fail);
  sent.end(text);
});

/** What every script on the page can use: things are found by the words on them. */
const UI = `
  const $ = (css, root = document) => root.querySelector(css);
  const $$ = (css, root = document) => [...root.querySelectorAll(css)];
  const tick = (ms = 30) => new Promise((done) => setTimeout(done, ms));
  const seen = (node) => !node.closest('[hidden]') && node.getClientRects().length > 0;
  const words = (node) => (node.getAttribute('aria-label') || node.textContent).trim();
  const onTop = () => $$('dialog[open]').pop() ?? document;
  const button = (label, root = onTop()) => {
    const all = $$('button, a[href], [role=radio]', root).filter(seen);
    const found = all.filter((node) => words(node) === label || node.textContent.trim() === label).pop()
      ?? all.filter((node) => node.textContent.trim().startsWith(label)).pop();
    if (!found) throw new Error('no button "' + label + '" among: ' + all.map(words).join(' | '));
    return found;
  };
  const field = (label, root = onTop()) => {
    const all = $$('.field', root).filter(seen);
    const found = all.filter((node) => $('.legend', node)?.textContent.trim() === label).pop();
    if (!found) throw new Error('no field "' + label + '" among: ' + all.map((node) => $('.legend', node)?.textContent).join(' | '));
    return $('input, select, textarea', found);
  };
  const set = (node, value) => {
    const kind = { SELECT: HTMLSelectElement, TEXTAREA: HTMLTextAreaElement }[node.tagName] ?? HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  };
`;

let appium = null;
const stopAppium = async () => {
  if (!appium) return;
  try { process.kill(-appium.pid, 'SIGKILL'); } catch { /* it had already stopped */ }
  appium = null;
  await wait(1000);
};
const startAppium = async () => {
  await stopAppium();
  mkdirSync(SHOTS, { recursive: true });
  appium = spawn(join(HERE, 'node_modules/.bin/appium'), ['--log', join(SHOTS, 'appium.log'), '--log-level', 'error:debug'], { cwd: HERE, stdio: 'ignore', detached: true });
  for (let tries = 0; ; tries += 1) {
    try { await ask('GET', '/status', undefined, 2000); return; } catch (error) { if (tries > 90) throw new Error(`Appium did not start: ${error.message}`); }
    await wait(1000);
  }
};

/** The finger that says it comes from the edge: see edge.c. Started once, because an iPhone can take a minute to let it in. */
async function startEdge(udid) {
  const tool = spawn('xcrun', ['simctl', 'spawn', udid, process.env.EDGE], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: tool.stdout })[Symbol.asyncIterator]();
  const hear = async (word, ms) => {
    let clock;
    const late = new Promise((_, fail) => { clock = setTimeout(() => fail(new Error(`the edge of the screen: not "${word}" in ${ms / 1000} s`)), ms); });
    const line = await Promise.race([lines.next(), late]).finally(() => clearTimeout(clock));
    if (!line.value?.startsWith(word)) throw new Error(`the edge of the screen: ${line.done ? 'it stopped' : line.value}`);
    return line.value;
  };
  const began = Date.now(); const times = [];
  for (const word of ['started', 'ready']) { await hear(word, 180000); times.push(Math.round((Date.now() - began) / 100) / 10); }
  return { times, swipe: async (...numbers) => { tool.stdin.write(`${numbers.join(' ')}\n`); return hear('done', 120000); }, stop: () => tool.kill() };
}

export async function connect({ udid, url }) {
  const always = {
    platformName: 'iOS',
    browserName: 'Safari',
    'appium:automationName': 'XCUITest',
    'appium:udid': udid,
    'appium:safariInitialUrl': url,
    'appium:additionalWebviewBundleIds': ['*'],
    'appium:includeSafariInWebviews': true,
    'appium:forceSimulatorSoftwareKeyboardPresence': true,
    // Nobody looks at the window of the simulator, and Appium would start the
    // iPhone a second time only to open it.
    'appium:isHeadless': true,
    'appium:skipLogCapture': true,
    'appium:webviewConnectTimeout': 240000,
    'appium:wdaLaunchTimeout': 420000,
    'appium:simulatorStartupTimeout': 300000,
    'appium:newCommandTimeout': 900,
    'appium:noReset': true,
    // Nothing here waits for the iPhone to be still: a page with a clock in it never is.
    'appium:waitForQuiescence': false,
    'appium:settings[waitForIdleTimeout]': 0,
    'appium:settings[animationCoolOffTimeout]': 0,
    ...(process.env.WDA ? { 'appium:usePreinstalledWDA': true, 'appium:prebuiltWDAPath': process.env.WDA } : {}),
  };
  // Some of GitHub's Macs never get there the first time. Only this is tried
  // again: a check that fails has failed.
  let session = null;
  for (let tries = 1; !session; tries += 1) {
    await startAppium();
    try { session = await ask('POST', '/session', { capabilities: { alwaysMatch: always } }, 420000); } catch (error) {
      console.log(`Safari did not open (${tries}): ${error.message}`);
      if (tries === 2) { await stopAppium(); throw error; }
    }
  }
  const { sessionId } = session;
  const at = `/session/${sessionId}`;
  const native = (name, args = {}) => ask('POST', `${at}/execute/sync`, { script: `mobile: ${name}`, args: [args] });

  let context = null;
  const use = async (name) => { if (context !== name) { await ask('POST', `${at}/context`, { name }); context = name; } };

  /** The page of DOMUS, in Safari or in the installed app: found by its address. */
  const pages = async () => (await native('getContexts', { waitForWebviewMs: 0 })).filter((one) => one.id !== NATIVE);
  let page = null;
  const attach = async (which = () => true, ms = 120000) => {
    let all = [];
    for (const more = patience(ms, 20000); more();) {
      all = await pages();
      const mine = all.filter((one) => one.url?.startsWith(url) && which(one));
      if (mine.length) { page = mine.pop(); context = null; await use(page.id); return page; }
      await wait(2000);
    }
    throw new Error(`the page of DOMUS is not open, only: ${all.map((one) => `${one.bundleId} ${one.url}`).join(', ') || 'no page at all'}`);
  };

  let asked = 0;
  const run = (script) => ask('POST', `${at}/execute/sync`, { script, args: [] });
  /** Runs a script on the page. It may wait, and what it returns comes back. */
  const read = async (body) => {
    if (!page) await attach();
    await use(page.id);
    const mine = asked += 1;
    // Appium loses a promise when the iPhone stops for a while. So the answer is
    // left on the page, and fetched from there. A page that is closed says so
    // first, one that crashes does not.
    await run(`if (!window.__answers) { sessionStorage.removeItem('__left'); addEventListener('pagehide', () => { sessionStorage.setItem('__left', 'yes'); }); }
      const all = window.__answers ??= {}; (async () => { ${UI} ${body} })().then((value) => { all[${mine}] = { value }; }, (error) => { all[${mine}] = { error: String(error?.message ?? error) }; });`);
    for (const more = patience(90000); ;) {
      const answer = await run(`if (!window.__answers) return { error: sessionStorage.getItem('__left') ? '${LOADED}' : '${STOPPED}' }; const one = window.__answers[${mine}]; delete window.__answers[${mine}]; return one ?? null;`);
      if (answer?.error) throw new Error(answer.error);
      if (answer) return answer.value ?? null;
      if (!more()) throw new Error('the page gives no answer');
      await wait(30);
    }
  };
  const until = async (test, what, ms = 20000) => {
    for (const more = patience(ms); ;) {
      const value = await read(`return (${test});`).catch(() => null);
      if (value) return value;
      if (!more()) throw new Error(`waited for ${what}`);
      await wait(200);
    }
  };
  /** For what makes the page load again: the answer may be gone with the old page. */
  const leave = (body) => read(`${body} return true;`).catch((error) => { if (error.message !== LOADED) throw error; });

  // Where the page begins on the glass: asked with one touch in the middle, on
  // a sheet laid over everything so that it presses nothing.
  let map = null;
  const calibrate = async () => {
    const size = await read(`
      window.__sheet?.remove();
      const sheet = window.__sheet = document.createElement('div');
      sheet.popover = 'manual';
      sheet.style.cssText = 'position:fixed;inset:0;width:auto;height:auto;margin:0;border:0;padding:0;opacity:.01;background:#000;touch-action:none';
      document.body.append(sheet); sheet.showPopover(); window.__at = null;
      sheet.addEventListener('pointerdown', (event) => { window.__at = [event.clientX, event.clientY]; }, { once: true });
      return [screen.width, screen.height, innerWidth, innerHeight];`);
    const [w, h] = size[2] > size[3] ? [Math.max(size[0], size[1]), Math.min(size[0], size[1])] : [Math.min(size[0], size[1]), Math.max(size[0], size[1])];
    await native('tap', { x: w / 2, y: h / 2 });
    const reached = await until('window.__at', 'a touch in the middle to reach the page', 5000);
    // Time for the ones that were late as well: they are not for the page.
    await wait(600);
    await read('window.__sheet.remove(); await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); return true;');
    map = { w, h, dx: w / 2 - reached[0], dy: h / 2 - reached[1] };
    return map;
  };
  /** A page that has just loaded can stay deaf for ten seconds, or until it is
      opened again: whether it feels a touch by now. */
  const feels = async () => {
    for (const more = patience(45000, 6000); ;) {
      if (await calibrate().then(() => true, () => false)) return true;
      if (!more()) { await read('window.__sheet?.remove(); return true;').catch(() => {}); return false; }
    }
  };
  /** A new iPhone is busy for minutes, and loses touches: ready when it draws smoothly and feels three in a row at once. */
  let edge = null;
  const settle = async (ms = 480000) => {
    const began = Date.now(); const seen = [];
    edge ??= await startEdge(udid);
    for (let good = 0; good < 3;) {
      const frames = await read('let frames = 0; const from = performance.now(); while (performance.now() - from < 1000) { await new Promise(requestAnimationFrame); frames += 1; } return frames;');
      const from = Date.now(); const felt = await calibrate().then(() => true, () => false); const took = Date.now() - from;
      good = frames >= 45 && felt && took < 3500 ? good + 1 : 0;
      seen.push(`${frames}/${felt ? took : 'lost'}`);
      if (Date.now() - began > ms) throw new Error(`the iPhone never became quick: ${seen.join(' ')}`);
    }
    return { seconds: Math.round((Date.now() - began) / 1000), edge: edge.times, seen: seen.slice(-12).join(' ') };
  };
  const glass = (x, y) => ({ x: x + map.dx, y: y + map.dy });

  /** Where something is on the glass. The page is scrolled only to reach what is
      out of sight, as a person would: when the Mac is slow, the iPhone can still
      press where things were before. Then it waits until all is still: the bar of
      Safari comes and goes by itself, and moves the page with it. */
  const place = async (find) => {
    const spot = await read(`
      const node = (() => { ${find} })(); if (!node) throw new Error('nothing to touch');
      window.__meant = node;
      const look = () => {
        const box = node.getBoundingClientRect(); const x = box.x + box.width / 2; const y = box.y + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        return { x, y, height: box.height, free: !!hit && (node.contains(hit) || hit.contains(node)), seen: y > 0 && y < visualViewport.height };
      };
      const { seen: inSight, free } = look();
      if (!inSight || !free) node.scrollIntoView({ block: 'center', behavior: 'instant' });
      const now = () => { const { x, y, height } = node.getBoundingClientRect(); return [x, y, height, innerHeight, visualViewport.height, visualViewport.offsetTop].join(' '); };
      for (let same = 0, last = now(), i = 0; same < 4 && i < 40; i += 1) { await tick(100); const next = now(); same = next === last ? same + 1 : 0; last = next; }
      return look();`);
    if (!spot.seen) throw new Error('it is off the page, or behind the keyboard');
    if (!spot.free) throw new Error('something is over it');
    return spot;
  };
  let lost = 0;
  /** A finger on the glass, for a moment or for some seconds. What counts is the
      press that the page makes of it: when the Mac stands still with the finger
      down, the iPhone takes it for a long one and presses nothing. */
  const press = async (x, y, seconds) => {
    if (!map) await calibrate();
    await read(`
      if (!window.__feels) {
        window.__feels = true;
        const reached = (what) => ({ target }) => {
          const meant = window.__meant; window[what] = true;
          if (meant?.isConnected && !meant.contains(target) && !target.contains(meant)) window.__instead = words(target).slice(0, 60) || target.tagName;
        };
        addEventListener('pointerdown', reached('__felt'), true);
        addEventListener('click', reached('__pressed'), true);
      }
      window.__felt = false; window.__pressed = false; window.__instead = null; return true;`);
    for (let tries = 1; ; tries += 1) {
      await native(seconds ? 'touchAndHold' : 'tap', { ...glass(x, y), ...(seconds ? { duration: seconds } : {}) });
      await wait(350);
      // A page that is gone after the touch has felt it.
      const felt = await until(`window.${seconds ? '__felt' : '__pressed'} !== false`, 'the touch', 5000).catch(() => false);
      const instead = await read('return window.__instead ?? null;').catch(() => null);
      if (instead) throw new Error(`the finger touched "${instead}" instead`);
      if (felt) return;
      if (tries === 3) throw new Error('the page felt none of three touches');
      lost += 1; console.log('a touch the simulator lost, made again');
    }
  };

  // The iPhone itself, outside the page: its buttons go by what is written on them.
  const named = (label) => `label ==[c] "${label}" OR name ==[c] "${label}" OR label ==[c] "${label}…"`;
  const find = async (predicate) => { await use(NATIVE); const found = await ask('POST', `${at}/element`, { using: '-ios predicate string', value: predicate }); return Object.values(found)[0]; };
  const click = async (element) => { await use(NATIVE); await ask('POST', `${at}/element/${element}/click`, {}); };
  const source = async () => { await use(NATIVE); return native('source', { format: 'description' }); };
  /** Everything written on the screen now: what to say when a button is not there. */
  const written = async () => [...new Set([...(await source()).matchAll(/(Button|Cell|Icon|Key|Alert|Sheet|Switch)[^\n]*label: '([^'\n]+)'/g)].map((one) => `${one[1]} ${one[2]}`))].join(' | ');
  /** Presses the first of these to appear. Several names, because every iOS changes them. */
  const pressNamed = async (labels, { kinds = ['Button', 'Cell'], ms = 20000 } = {}) => {
    const what = `type IN {${kinds.map((kind) => `"XCUIElementType${kind}"`).join(', ')}} AND visible == 1 AND enabled == 1 AND (${labels.map(named).join(' OR ')})`;
    for (const more = patience(ms); ;) {
      try { await click(await find(what)); return true; } catch (error) {
        if (!/no such element|stale element|not visible|not interactable/i.test(error.message)) throw error;
      }
      if (!more()) throw new Error(`no "${labels.join('", "')}" on the screen, only: ${(await written().catch((error) => error.message)).slice(0, 900)}`);
      await wait(500);
    }
  };
  const isThere = (labels, kinds, ms) => pressNamed(labels, { kinds, ms }).then(() => true, (error) => { if (/^no "/.test(error.message)) return false; throw error; });

  /** Safari's own way: Share, Add to Home Screen, Add. */
  const install = async () => {
    // Safari of iOS 26 keeps Share behind the three dots.
    if (!await isThere(['Share'], ['Button'], 1000)) {
      await pressNamed(['More', 'MoreMenu', 'MoreMenuButton', 'Page Menu']);
      await pressNamed(['Share'], { kinds: ['Button', 'Cell', 'MenuItem', 'StaticText'] });
    }
    if (!await isThere(['Add to Home Screen'], ['Button', 'Cell'], 8000)) {
      await pressNamed(['View More']);
      await pressNamed(['Add to Home Screen']);
    }
    // Grey until the iPhone has fetched the icon.
    await pressNamed(['Add'], { kinds: ['Button'], ms: 60000 });
    const kept = join(homedir(), 'Library/Developer/CoreSimulator/Devices', udid, 'data/Library/WebClips');
    for (let tries = 0; !(existsSync(kept) && readdirSync(kept).some((name) => name.endsWith('.webclip'))); tries += 1) {
      if (tries === 20) throw new Error(`the iPhone has not kept the app: ${(await written()).slice(0, 600)}`);
      await wait(1000);
    }
  };
  /** The installed app, closed and opened from its icon. Safari is closed too: its page sleeps behind and never answers. */
  const pressIcon = async () => {
    for (const bundleId of [SAFARI, WEB_APP]) await native('terminateApp', { bundleId });
    await native('pressButton', { name: 'home' });
    await wait(1000);
    for (let tries = 0; ; tries += 1) {
      if (await isThere(['DOMUS'], ['Icon'], 3000)) break;
      if (tries === 4) throw new Error(`no icon of DOMUS, only: ${(await written()).slice(0, 900)}`);
      await native('swipe', { direction: 'left' });
      await wait(700);
    }
    page = null; map = null;
  };
  /** For its first ten minutes a new iPhone can open the app and give it no page:
      it stays white, until it is opened once more. A page that is there and
      shows nothing is another matter, and is never opened again. */
  const openApp = async () => {
    for (let tries = 1; ; tries += 1) {
      await pressIcon();
      try { await attach((one) => one.bundleId !== SAFARI); return; } catch (error) {
        console.log(`the app got no page from the iPhone (${tries}): ${error.message}`);
        if (tries === 8 || !/not open/.test(error.message)) throw error;
      }
    }
  };
  /** Safari, closed and opened again on the page it had. */
  const openSafari = async () => {
    await native('terminateApp', { bundleId: SAFARI });
    await wait(500);
    await native('activateApp', { bundleId: SAFARI });
    page = null; map = null;
    await attach();
  };

  const phone = {
    install, openApp, openSafari, settle, feels, native, attach, read, until, leave, place, press,
    /** How many touches were made again because the simulator lost them. */
    lost: () => lost,
    /** Waits for something written outside the page, by the iPhone itself. */
    untilWritten: async (what, ms = 20000) => {
      for (const more = patience(ms); ;) {
        const all = await written();
        if (what.test(all)) return all;
        if (!more()) throw new Error(`the iPhone does not show ${what}, only: ${all.slice(0, 900)}`);
        await wait(700);
      }
    },
    /** The swipe that goes back, from the left edge: a touch that says it begins there.
        A quick one: of 67 like this the iPhone missed none, of 68 that took 0.7 seconds 15. */
    swipeBack: () => edge.swipe(0.001, 0.5, 0.9, 0.5, 0.2),
    tap: async (label) => { const spot = await place(`return button(${JSON.stringify(label)});`); await press(spot.x, spot.y); },
    /** A touch at a place found before, whatever the page makes of it. */
    touch: (x, y) => native('tap', glass(x, y)),
    tapField: async (label) => { const spot = await place(`return field(${JSON.stringify(label)});`); await press(spot.x, spot.y); },
    /** One finger along the glass, in points of the glass itself. It moves from the instant it lands. */
    drag: async (from, to, seconds = 0.35, steps = 6) => {
      await use(NATIVE);
      const moves = Array.from({ length: steps }, (_, i) => ({ type: 'pointerMove', duration: Math.round((seconds * 1000) / steps),
        x: Math.round(from[0] + ((to[0] - from[0]) * (i + 1)) / steps), y: Math.round(from[1] + ((to[1] - from[1]) * (i + 1)) / steps) }));
      await ask('POST', `${at}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [
        { type: 'pointerMove', duration: 0, x: Math.round(from[0]), y: Math.round(from[1]) },
        { type: 'pointerDown', button: 0 }, ...moves, { type: 'pointerUp', button: 0 }] }] });
      // Without this the finger is never lifted.
      await ask('DELETE', `${at}/actions`);
      await wait(600);
    },
    turn: async (orientation) => { await ask('POST', `${at}/orientation`, { orientation }); map = null; await wait(1500); },
    shot: async (name) => { mkdirSync(SHOTS, { recursive: true }); writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(await ask('GET', `${at}/screenshot`), 'base64')); },
    /** What is on the glass now, to be compared with another moment. */
    picture: () => ask('GET', `${at}/screenshot`),
    /** How much of two pictures is not the same, from 0 to 1. The page itself
        looks, because it can open a picture. The clock at the top is left out. */
    unlike: (one, other) => read(`
      const open = async (text) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
        const sheet = Object.assign(document.createElement('canvas'), { width: 100, height: 200 }).getContext('2d', { willReadFrequently: true });
        sheet.drawImage(image, 0, 0, 100, 200); return sheet.getImageData(0, 20, 100, 180).data;
      };
      const [a, b] = [await open('${one}'), await open('${other}')]; let not = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) not += 1;
      return not / (a.length / 4);`),
    close: async () => { edge?.stop(); await ask('DELETE', at).catch(() => {}); await stopAppium(); },
  };
  return phone;
}
