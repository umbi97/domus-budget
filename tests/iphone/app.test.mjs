// DOMUS installed on the Home Screen of the simulated iPhone.
import assert from 'node:assert/strict';
import { both } from './both.mjs';
import { iphone, wait } from './domus.mjs';

const check = iphone({ installed: true });

both(check);

check('with the phone on its side nothing is under the notch', async ({ phone, fresh }) => {
  await fresh('Entry');
  await phone.turn('LANDSCAPE');
  try {
    const under = [];
    for (const screen of ['add', 'movements', 'stats', 'investments', 'settings', 'help']) {
      under.push(...await phone.read(`
        location.hash = '#/${screen}'; await tick(700);
        $('.skip').focus(); await tick(100); // only then it is there
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:env(safe-area-inset-left);right:env(safe-area-inset-right)';
        document.body.append(probe); const { left, right } = probe.getBoundingClientRect(); probe.remove();
        if (left < 40 || innerWidth < innerHeight) throw new Error('the phone is not on its side: ' + [left, innerWidth, innerHeight]);
        return $$('body *').filter((node) => seen(node) && !node.closest('.sr-only') && !node.parentElement.closest('svg')
            && (node.matches('svg, input, select, button') || [...node.childNodes].some((one) => one.nodeType === 3 && one.textContent.trim())))
          .map((node) => [node, node.getBoundingClientRect()])
          .filter(([, box]) => box.width > 2 && box.bottom > 0 && (box.left < left - 0.5 || box.right > right + 0.5))
          .map(([node, box]) => '${screen}: ' + (words(node) || node.tagName).slice(0, 30) + ' ' + Math.round(box.left) + '-' + Math.round(box.right));`));
    }
    assert.deepEqual(under, []);
  } finally { await phone.turn('PORTRAIT'); }
});

check('an export opens the window of the iPhone, and DOMUS stays', async ({ phone, fresh, reopen }) => {
  await fresh('Ledger');
  await phone.read('window.__same = true; return true;');
  await phone.tap('Export');
  await wait(500);
  await phone.tap('Excel (.xlsx)');
  await phone.untilWritten(/Save to Files/, 20000);
  assert.deepEqual(await phone.read(`return [window.__same === true, !!$('.main')];`), [true, true]);
  await reopen();
});
