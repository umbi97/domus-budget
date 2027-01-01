// What has to hold in Safari and in the installed app alike. Each of these was
// once wrong on a real iPhone, and could not be seen anywhere else.
import assert from 'node:assert/strict';
import { wait } from './domus.mjs';

const LEDGER = '#/movements';

export function both(check) {
  check('a back swipe closes the window, and the next one goes back a screen', async ({ fresh, go, openEntry, back, state }) => {
    await fresh('Stats');
    await go('Ledger');
    await openEntry();
    await back();
    assert.deepEqual(await state(), { windows: 0, screen: LEDGER, subject: null });
    await back();
    assert.deepEqual(await state(), { windows: 0, screen: '#/stats', subject: null });
  });

  // Safari passes over the steps that a page adds to its history long after the
  // last touch, and over the page they belong to. Hence the pauses.
  check('a back swipe never takes away what is being typed, not even after a pause', async ({ phone, fresh, go, openEntry, write, back, state, windowsClosed }) => {
    await fresh('Stats');
    await go('Ledger');
    await openEntry();
    await write('Subject', 'No hurry');
    await wait(12000);
    await back();
    assert.deepEqual(await state(), { windows: 2, screen: LEDGER, subject: 'No hurry' }, 'it asks');
    await wait(12000);
    await back();
    const { windows, ...rest } = await state();
    assert.deepEqual(rest, { screen: LEDGER, subject: 'No hurry' }, 'a second swipe, still without a touch');
    assert.ok(windows >= 1, 'the window is still open');
    if (windows === 2) await phone.tap('Keep writing');
    await wait(12000);
    await back();
    assert.deepEqual(await state(), { windows: 2, screen: LEDGER, subject: 'No hurry' }, 'it asks again');
    // For three seconds the glass shows another page, and DOMUS feels no touch.
    await wait(3000);
    await phone.tap('Discard');
    await windowsClosed();
    assert.equal((await state()).screen, LEDGER);
  });

  // Where there is no step left for the swipe, Safari goes to the page before.
  // DOMUS is back at once, but for three seconds the glass shows the other page.
  check('a touch on the picture of another page changes nothing', async ({ phone, fresh, go, openEntry, write, back, state }) => {
    const chosen = () => phone.read(`return button('Income').getAttribute('aria-checked');`);
    const since = () => phone.read('return performance.now() - window.__swiped;');
    for (let tries = 1; ; tries += 1) {
      await fresh('Stats');
      await go('Ledger');
      await openEntry();
      await write('Subject', 'Not seen');
      const { x, y } = await phone.place(`return button('Income');`);
      await phone.read(`
        addEventListener('popstate', () => { window.__swiped = performance.now(); window.__touched = null; });
        addEventListener('touchstart', () => { window.__touched ??= performance.now(); }, { capture: true, passive: true });
        return true;`);
      await wait(12000);
      await back();
      await wait(12000);
      await back(0);
      // While the swipe is still coming to rest the iPhone keeps the touches for itself.
      await wait(Math.max(0, 900 - await since()));
      await phone.touch(x, y);
      await wait(400);
      const after = await phone.read('return window.__touched && window.__touched - window.__swiped;');
      if (after !== null && after < 3200) break;
      // A Mac that stands still can be late, and then this says nothing.
      const why = after === null ? 'a touch that never came' : `a touch that came too late, after ${Math.round(after)} ms`;
      if (tries === 3) throw new Error(`${why}, three times`);
      console.log(`${why}: once more`);
    }
    assert.equal(await chosen(), 'false', 'nobody could see what was touched');
    assert.deepEqual(await state(), { windows: 1, screen: LEDGER, subject: 'Not seen' });

    await wait(Math.max(0, 3600 - await since()));
    const then = await phone.picture();
    await phone.tap('Income');
    assert.equal(await chosen(), 'true', 'afterwards it counts');
    await phone.tap('Expense');
    await wait(3000);
    const not = await phone.unlike(then, await phone.picture());
    assert.ok(not < 0.02, `when touches count again, the glass has to show the page: ${Math.round(not * 100)}% of it was something else`);
  });

  check('after "Keep writing" the keyboard opens again, below the field', async ({ phone, fresh, openEntry, write, back }) => {
    await fresh('Ledger');
    await openEntry();
    await write('Subject', 'Half done');
    await back();
    await phone.tap('Keep writing');
    await wait(700);
    const tall = await phone.read('return visualViewport.height;');
    await phone.tapField('Subject');
    await phone.until(`visualViewport.height < ${tall - 150}`, 'the keyboard', 10000);
    await wait(700);
    const { bottom, height, text } = await phone.read(`const it = document.activeElement; return { bottom: it.getBoundingClientRect().bottom, height: visualViewport.height, text: it.value };`);
    assert.equal(text, 'Half done');
    assert.ok(bottom <= height, `the field ends at ${bottom}, the keyboard begins at ${height}`);
  });

  check('an entry half typed is still there after closing DOMUS', async ({ phone, fresh, go, write, reopen }) => {
    await fresh('Entry');
    for (const key of ['4', '2', 'Next']) await phone.tap(key);
    await write('Subject', 'Half typed');
    await wait(1500);
    await reopen();
    await go('Entry');
    const found = await phone.read(`return { amount: $('#amount')?.value, line: $('.slip__found')?.textContent ?? '', subject: field('Subject').value };`);
    assert.equal(found.amount, '42');
    assert.equal(found.subject, 'Half typed');
    assert.match(found.line, /Not saved yet/);
    await phone.tap('Start again');
    await wait(600);
    assert.deepEqual(await phone.read(`return [$('#amount').value, !!$('.slip__found')];`), ['', false]);
  });

  // Safari leaves the highlight of a mouse under the finger. When a line goes
  // away, what moves up to that place lights up as if it had been chosen.
  check('after "Start again" only one kind looks chosen', async ({ phone, fresh, write, reload }) => {
    await fresh('Entry');
    for (const key of ['4', '2', 'Next']) await phone.tap(key);
    await write('Subject', 'Half typed');
    await wait(1500);
    await reload();
    await phone.until(`$('.slip__found')`, 'the line that says it was not saved', 5000);
    await phone.tap('Start again');
    await wait(700);
    const kinds = await phone.read(`return $$('.segmented__item').filter(seen).map((node) => [words(node), node.getAttribute('aria-checked') === 'true', getComputedStyle(node).backgroundColor]);`);
    assert.equal(kinds.filter(([, chosen]) => chosen).length, 1);
    const others = new Set(kinds.filter(([, chosen]) => !chosen).map(([, , colour]) => colour));
    assert.equal(others.size, 1, `those not chosen should look alike: ${JSON.stringify(kinds)}`);
  });

  check('a finger that rests selects no words and opens no preview', async ({ phone, fresh, go }) => {
    await fresh('Entry');
    for (const [what, find] of [
      ['a key', `return $$('.key').filter(seen)[4];`],
      ['a choice', `return $$('.segmented__item').filter(seen)[1];`],
      ['a screen at the bottom', `return $$('.tabs__item')[2];`],
    ]) {
      const { x, y } = await phone.place(find);
      await phone.press(x, y, 0.9);
      await wait(700);
      assert.equal(await phone.read('return String(getSelection());'), '', what);
    }
    // Under a preview the page would not feel this.
    await go('Ledger');
  });

  check('back from the Home Screen all is as it was, and the server is asked at once', async ({ phone, fresh, openEntry, write, away, state }) => {
    await fresh('Ledger');
    await openEntry();
    await write('Subject', 'Back soon');
    await phone.read(`
      window.__asked = []; window.__seen = null; const real = window.fetch;
      // Tenths of a second, counted by the page: they stop when the Mac stands still.
      let time = 0; setInterval(() => { time += 1; }, 100);
      window.fetch = (...what) => { window.__asked.push(time); return real(...what); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') window.__seen = time; });
      return true;`);
    await away(5);
    await phone.until('window.__seen !== null', 'DOMUS to be in front again', 15000);
    const after = await phone.until(`(() => { const next = window.__asked.find((time) => time >= window.__seen); return next !== undefined && { tenths: next - window.__seen }; })()`, 'the server to be asked', 45000);
    assert.ok(after.tenths < 30, `the server was asked after ${after.tenths / 10} s`);
    assert.deepEqual(await state(), { windows: 1, screen: LEDGER, subject: 'Back soon' });
  });

  check('an update waits until the window is closed', async ({ phone, server, fresh, openEntry, write, state }) => {
    await fresh('Ledger');
    await openEntry();
    await write('Subject', 'During the update');
    await phone.read('window.__same = true; return true;');
    const name = server.update();
    await phone.read('(await navigator.serviceWorker.getRegistration()).update(); return true;').catch(() => {});
    await phone.until(`(await caches.keys()).includes('${name}')`, 'the update to arrive', 30000);
    await wait(5000);
    assert.equal(await phone.read('return window.__same === true;'), true, 'the page was not loaded again');
    assert.deepEqual(await state(), { windows: 1, screen: LEDGER, subject: 'During the update' });
    await phone.tap('Save changes');
    await phone.until('!window.__same', 'the page to be loaded again after saving', 20000);
    await phone.until(`$$('.main .row').some((row) => row.textContent.includes('During the update'))`, 'the entry, with its change', 20000);
  });
}
