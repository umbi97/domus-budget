// Every screen at the sizes of an iPhone, in Safari's own engine.
//
//   cd tests/sizes
//   npm ci && npx playwright install webkit
//   node --test sizes.test.mjs
//
// It looks for what a pair of eyes would see at once: something past the edge of
// the screen, words cut or squeezed into nothing, words printed over each other,
// a button too small for a finger. A picture of every screen goes in shots/.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { webkit } from 'playwright-webkit';
import { startServer } from '../server.mjs';

// The same day every time: the same version always shows the same figures.
const TODAY = '2026-11-18';
const SHOTS = process.env.SHOTS ?? 'shots';
const SCREENS = ['add', 'movements', 'stats', 'investments', 'settings', 'help'];

// First SE, SE, 12 to 14, 15 and 16, 17, 11, Plus, Pro Max; then on its side,
// and the widths of a small tablet, where the wide layout has least room.
const SIZES = [[320, 568], [375, 667], [390, 844], [393, 852], [402, 874], [414, 896], [430, 932], [440, 956],
  [844, 390], [768, 1024], [896, 414], [1000, 700]];
const LARGE_TEXT_SIZES = [[320, 568], [375, 667], [414, 896]];

// Seen, and small enough to wait. Whoever repairs one takes it out of here.
/** @type {RegExp[]} */
const KNOWN = [];

// Runs on the page. `large` is for letters twice as large.
const FAULTS = (large) => {
  // Made to end in dots when there is no room: all of it is in the window that
  // a touch opens. Twice as large, the name of the budget gives way altogether.
  const ENDS_IN_DOTS = '.row__text, .counter-head__name, .counter-head__role';
  const GIVES_WAY = large ? '.counter-head__name, .counter-head__role' : ':not(*)';

  const CONTROLS = 'button, a[href], input, select, textarea, summary';

  const faults = new Set();
  const root = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
  const shown = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' && !node.closest('.sr-only');
  const name = (node) => (node.getAttribute('aria-label') || node.textContent || node.placeholder || node.className?.toString() || node.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const scrolls = (node) => { for (let up = node.parentElement; up && up !== document.body && up !== root; up = up.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(up).overflowX)) return true; return false; };
  const all = [...root.querySelectorAll('*')].filter(shown);

  if (document.documentElement.scrollWidth > innerWidth) faults.add(`the page is wider than the screen: ${document.documentElement.scrollWidth}`);
  for (const node of all) {
    const box = node.getBoundingClientRect(); const style = getComputedStyle(node); const text = node.children.length === 0 && node.textContent.trim();
    if ((box.right > innerWidth + 1 || (box.left < -1 && box.right > 0)) && !node.closest('svg') && !scrolls(node)) faults.add(`past the edge: ${name(node)}`);
    if (text && !node.closest('svg') && /hidden|clip/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1 && !node.matches(ENDS_IN_DOTS)) faults.add(`cut: ${name(node)} (${node.clientWidth} of ${node.scrollWidth})`);
    // Also what is not words alone: a button, a menu, a stamp with an icon in it.
    const says = node.matches(CONTROLS) || [...node.childNodes].some((one) => one.nodeType === 3 && one.textContent.trim());
    if (says && !node.closest('svg')) {
      for (let up = node.parentElement; up && up !== root; up = up.parentElement) {
        const edge = up.getBoundingClientRect();
        if (/hidden|clip/.test(getComputedStyle(up).overflowX) && (box.right > edge.right + 1 || box.left < edge.left - 1)) { faults.add(`cut by the edge of <${up.localName} class="${up.className}">: ${name(node)}`); break; }
      }
    }
    if (text && node.matches('.total-cell *') && box.right > node.closest('.total-cell').getBoundingClientRect().right) faults.add(`out of its box: ${name(node)}`);
    if (text.length > 4 && !node.closest('svg') && style.position !== 'absolute' && !node.matches(GIVES_WAY) && box.width < 1.5 * parseFloat(style.fontSize)) faults.add(`squeezed: ${name(node)}`);
    if (node.matches(CONTROLS) && !node.closest('p, li') && !node.matches('.check input') && Math.min(box.width, box.height) < 24) faults.add(`too small to touch: ${name(node)} (${Math.round(box.width)} by ${Math.round(box.height)})`);
    if (node.matches('input[type=date]')) {
      // What is cut inside a field does not show from outside: its least width does.
      // On a Mac, that is: elsewhere WebKit draws a date as a line of text.
      const least = (type) => { const free = node.cloneNode(); free.type = type; free.style.cssText = 'position:absolute;width:min-content;min-width:0'; node.after(free); const { width } = free.getBoundingClientRect(); free.remove(); return width; };
      const wants = least('date');
      if (wants !== least('text') && box.width < wants - 1) faults.add(`no room for the date: ${name(node)} (${Math.round(box.width)} of ${Math.round(wants)})`);
    }
    if (node.localName === 'svg' && !large && !node.querySelector('text') && parseFloat(style.width) < 10) faults.add(`crushed icon in: ${name(node.parentElement)}`);
  }
  const marks = [...root.querySelectorAll('svg text')].filter(shown).map((node) => [node.textContent, node.getBoundingClientRect()]);
  marks.forEach(([one, a], index) => marks.slice(index + 1).forEach(([other, b]) => {
    const above = 0.15 * a.height;   // empty in the box of any letter
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - above && b.top < a.bottom - above) faults.add(`one over the other: ${one} / ${other}`);
  }));
  return [...faults];
};

let server; let browser; const told = [];
before(async () => {
  mkdirSync(SHOTS, { recursive: true });
  server = await startServer({ today: TODAY });
  browser = await webkit.launch();
});
after(async () => {
  await browser?.close(); server?.stop();
  // On GitHub, so that it can be read without opening the whole log.
  if (process.env.GITHUB_ACTIONS && told.length) console.log(`::error title=Screen sizes::${told.join('\n').slice(0, 60000).replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
});

async function open(lang) {
  const context = await browser.newContext({ viewport: { width: 414, height: 896 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang === 'it' ? 'it-IT' : 'en-GB', serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00`));
  await page.goto(`http://${server.address}/`);
  await page.evaluate((to) => localStorage.setItem('lang', to), lang);
  await page.reload();
  await page.locator('.onboard .btn--primary').click();
  const boxes = page.locator('form input');
  await boxes.nth(0).fill(server.address);
  await boxes.nth(1).fill(server.code(lang));
  await boxes.nth(1).press('Enter');
  await page.waitForFunction(() => /^(Up to date|Aggiornato)$/.test(document.querySelector('.counter-head__status')?.textContent.trim()), null, { timeout: 40000 });
  return page;
}

for (const lang of ['en', 'it']) {
  test(`every screen, in ${lang}`, async (t) => {
    const page = await open(lang);
    const look = (which, picture, { sizes = SIZES, large = false } = {}) => t.test(which, async () => {
      await page.waitForTimeout(400);
      const found = [];
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(150);
        const faults = (await page.evaluate(FAULTS, large)).filter((one) => !KNOWN.some((known) => known.test(`${lang} ${which}, at ${width}: ${one}`)));
        found.push(...faults.map((one) => `at ${width}: ${one}`));
        if (faults.length || [320, 414, 844].includes(width)) await page.screenshot({ path: `${SHOTS}/${lang}-${picture}-${width}.png` });
      }
      if (found.length) told.push(`${lang} ${which}: ${found.join('; ')}`);
      assert.deepEqual(found, []);
    });
    const go = (screen, size) => page.evaluate(([to, letters]) => { location.hash = `#/${to}`; document.documentElement.style.fontSize = letters; }, [screen, size]);

    for (const screen of SCREENS) { await go(screen, ''); await look(screen, screen); }
    for (const screen of SCREENS) { await go(screen, '200%'); await look(`${screen}, letters twice as large`, `${screen}-large`, { sizes: LARGE_TEXT_SIZES, large: true }); }

    // The one window with two dates side by side.
    await go('movements', '');
    await page.getByRole('button', { name: /^(Filters|Filtri)/ }).click();
    await look('filters', 'filters');
    await go('movements', '200%');
    await look('filters, letters twice as large', 'filters-large', { sizes: LARGE_TEXT_SIZES, large: true });
    await page.keyboard.press('Escape');
    // Its step of the history goes a moment later, and would take the next screen with it.
    await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.windows);

    // Payments to decide about, as a shortcut hands them in: one read in full, one
    // put off, and one with nothing in it that DOMUS can read.
    await go('settings', '');
    await page.getByRole('radio', { name: /^(This device|Questo dispositivo)$/ }).click();
    const opened = page.waitForResponse(/inbox\/key/);
    await page.getByRole('button', { name: /^(Turn on|Attiva)$/ }).click();
    const { key } = await (await opened).json();
    await look('settings with payments on', 'settings-payments');
    await go('settings', '200%');
    await look('settings with payments on, letters twice as large', 'settings-payments-large', { sizes: LARGE_TEXT_SIZES, large: true });
    const card = (amount, shop) => `\nCard payment\n\nautorizzato pagamento ${amount} carta di debito XX1234 c/o ${shop} 18/11/26 09:10 .\n=====\n`;
    const sent = await fetch(`http://${server.address}/api/inbox`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({
      payments: `${card('1.234,56 EUR', `LA BOTTEGA DEI SAPORI ${lang}`)}${card('43,04 USD', `SUPERMARKET ${lang}`)}\n\n\nA very long line from a bank that says nothing of use about what was paid, or where, or when it was ${lang}\n=====` }) });
    assert.equal(sent.status, 200);
    await go('add', '');
    await page.reload();   // nobody has touched it: what arrives is shown at once
    await page.locator('.payment').waitFor();
    await look('a new payment', 'payment');
    await page.getByRole('button', { name: /^(Later|Più tardi)$/ }).click();
    await page.getByRole('button', { name: /^(Later|Più tardi)$/ }).click();
    await look('payments put off', 'payments-waiting');
    await page.waitForFunction(() => !document.querySelector('.toast'));
    await go('add', '200%');
    await look('payments put off, letters twice as large', 'payments-waiting-large', { sizes: LARGE_TEXT_SIZES, large: true });
    await go('add', '');
    await page.getByRole('button', { name: /^(Add now|Inserisci ora)$/ }).last().click();
    await look('the entry of a payment', 'payment-entry');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]') && !history.state?.windows);

    // With the server out of reach, above everything that is typed.
    await page.route('**/api/**', (route) => route.abort());
    await page.reload();
    await page.locator('.entry-layout > .kept').waitFor();
    await look('the server does not answer', 'kept');
    await go('add', '200%');
    await look('the server does not answer, letters twice as large', 'kept-large', { sizes: LARGE_TEXT_SIZES, large: true });
    await page.unroute('**/api/**');

    // The longest names a chart has, and as many as fit: "May–Aug 25" and the four after it.
    await go('stats', '');
    await page.locator('input[type=date]').first().fill('2025-05-01');
    await page.getByRole('radio', { name: /^(Four-monthly|Quadrimestrale)$/ }).click();
    await look('stats by thirds of a year', 'stats-by-thirds');
    await page.context().close();
  });
}
