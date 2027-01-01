// DOMUS in Safari, on the simulated iPhone.
import assert from 'node:assert/strict';
import { both } from './both.mjs';
import { iphone, wait } from './domus.mjs';

const check = iphone({ installed: false });

both(check);

check('pulling the page down does not lose what is being typed', async ({ phone, fresh }) => {
  await fresh('Entry');
  await phone.tap('9');
  await phone.read('window.__same = true; scrollTo(0, 0); return true;');
  await phone.drag([200, 110], [200, 640], 0.5, 12);
  await wait(2500);
  assert.deepEqual(await phone.read(`return [window.__same === true, $('#amount')?.value];`), [true, '9']);
});

check('the date fields are tall enough for a finger', async ({ phone, fresh }) => {
  await fresh('Stats');
  const tall = await phone.read(`return $$('input[type=date]').filter(seen).map((node) => Math.round(node.getBoundingClientRect().height));`);
  assert.equal(tall.length, 2);
  assert.ok(tall.every((height) => height >= 44), `they are ${tall} points tall`);
});

check('an export is not called saved while Safari still asks', async ({ phone, fresh, reopen }) => {
  await fresh('Ledger');
  await phone.tap('Export');
  await wait(500);
  // It is there for a few seconds only, and the Mac may stand still for longer.
  await phone.read(`
    window.__said = [];
    new MutationObserver(() => { const says = $('.toast__says')?.textContent; if (says) window.__said.push(says); }).observe(document.body, { childList: true, subtree: true });
    return true;`);
  await phone.tap('Excel (.xlsx)');
  const says = await phone.until('window.__said[0]', 'a word about the file', 10000);
  assert.match(says, /\.xlsx is ready/);
  // The question of Safari is still open.
  await reopen();
});
