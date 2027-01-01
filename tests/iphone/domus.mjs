// DOMUS open on the simulated iPhone, and what the checks do with it.
import { after, before, test } from 'node:test';
import { connect, wait } from './phone.mjs';
import { startServer } from '../server.mjs';

export { wait };

async function begin(installed) {
  const server = await startServer();
  const phone = await connect({ udid: process.env.IPHONE, url: `http://${server.address}/` });
  let lost = 0;

  const open = () => (installed ? phone.openApp() : phone.openSafari());
  /** Loaded, and awake. */
  const ready = async () => {
    for (let tries = 1; ; tries += 1) {
      await phone.until(`document.readyState === 'complete' && ($('.main') || $('.onboard'))`, 'DOMUS', 40000);
      if (await phone.feels()) return;
      if (tries === 3) throw new Error('the page feels no touch');
      console.log('a page that felt no touch, opened again');
      await open();
    }
  };
  const windowsClosed = () => phone.until(`!$('dialog[open]')`, 'the windows to close', 5000);

  /** Goes to a screen by its name at the bottom, with a touch: what a script does counts for less in Safari's history. */
  const go = async (tab) => {
    const [at, now] = await phone.read(`return [button(${JSON.stringify(tab)}, $('.tabs')).getAttribute('href'), location.hash];`);
    if (at === now) return;
    await phone.tap(tab);
    await phone.until(`location.hash === ${JSON.stringify(at)}`, tab, 5000);
    await wait(500);
  };

  /** Closed altogether, and opened again. */
  const reopen = async () => {
    await open();
    await ready();
    await wait(500);
  };
  const reload = async () => {
    await phone.leave('window.__old = true; setTimeout(() => location.reload(), 300);');
    await phone.until('!window.__old', 'the page to load again', 40000);
    await ready();
    await wait(500);
  };

  /** A screen with nothing left on it from the check before: no window, no entry half typed. */
  const fresh = async (tab) => {
    const closed = await phone.read(`
      document.activeElement?.blur();
      for (let i = 0; i < 6 && $('dialog[open]'); i += 1) {
        ($$('button', onTop()).find((one) => words(one) === 'Discard') ?? $('.dialog__head .icon-btn', onTop())).click();
        await tick(350);
      }
      return !$('dialog[open]') && !!$('.main');`).catch(() => false);
    if (closed) await reload(); else await reopen();
    await phone.read(`location.hash = '#/add'; await tick(500); if ($('.slip__found')) button('Start again').click(); await tick(300); return true;`);
    await go(tab);
  };

  /** Opens an entry of the ledger, with a touch. */
  const openEntry = async () => {
    await phone.until(`$$('.main .row').length > 3`, 'the ledger');
    const row = await phone.place(`return $$('.main .row').filter((node) => $('.amount', node) && seen(node))[1];`);
    await phone.press(row.x, row.y);
    await phone.until(`$('dialog[open]')`, 'the window of the entry', 5000);
    await wait(500);
  };
  const write = (label, text) => phone.read(`set(field(${JSON.stringify(label)}), ${JSON.stringify(text)}); await tick(150); return true;`);

  /** How many windows are open, on which screen, and what the first one says under Subject. */
  const state = () => phone.read(`
    const first = $('dialog[open]'); let subject = null;
    try { subject = first && field('Subject', first).value; } catch { /* a window without it */ }
    return { windows: $$('dialog[open]').length, screen: location.hash, subject };`);

  /** The swipe from the left edge. The simulator can miss one:
      nothing at all happens then, and it is made again. One that does something
      wrong has happened, and is not repeated. */
  const back = async (rest = 700) => {
    await phone.read(`window.__went = false; addEventListener('popstate', () => { window.__went = true; }, { once: true }); return true;`);
    let tries = 0;
    for (let went = false; !went && tries < 8;) {
      tries += 1;
      await phone.swipeBack();
      went = await phone.until('window.__went !== false', 'a step back', 5000).catch(() => false);
      if (!went && tries < 8) { lost += 1; console.log('a swipe the simulator missed, made again'); }
    }
    await wait(rest);
    return tries;
  };
  /** A busy iPhone misses more of them: the checks begin after three in a row that were not. */
  const swipesWork = async () => {
    const seen = [];
    for (let good = 0; good < 3;) {
      await go('Stats');
      await go('Ledger');
      seen.push(await back());
      good = seen.at(-1) === 1 ? good + 1 : 0;
      if (seen.length === 12) throw new Error(`the back swipe does not work: ${seen.join(' ')}`);
    }
    lost = 0;
  };

  /** To the Home Screen, and back to the same page. */
  const away = async (seconds) => {
    const { bundleId } = await phone.native('activeAppInfo');
    await phone.native('pressButton', { name: 'home' });
    await wait(seconds * 1000);
    await phone.native('activateApp', { bundleId });
  };

  const pair = async () => {
    await phone.until(`$('.onboard .btn--primary')`, 'the first page', 40000);
    // DOMUS loads itself again as soon as it is paired.
    await phone.leave(`$('.onboard .btn--primary').click(); await tick(300);
      const inputs = $$('.form input', onTop()).filter((node) => node.closest('form'));
      set(inputs[0], '${server.address}'); set(inputs[1], '${server.code('iPhone')}'); await tick(100);
      window.__old = true; $('button[type=submit]', inputs[0].closest('form')).click();`);
    await phone.until('!window.__old', 'DOMUS to load itself again', 40000);
    await ready();
    await phone.until(`/^Up to date$/.test($('.counter-head__status')?.textContent.trim())`, 'the first sync', 40000);
  };

  const stop = async () => { await phone.close(); server.stop(); };
  try {
    await phone.attach();
    console.log(await phone.settle());
    if (installed) { await phone.install(); await phone.openApp(); }
    await ready();
    if (installed) console.log(await phone.settle());
    await pair();
    await swipesWork();
  } catch (error) {
    await phone.shot('it-did-not-start').catch(() => {});
    await stop();
    throw error;
  }
  return { phone, server, installed, go, reopen, reload, fresh, openEntry, write, state, back, away, windowsClosed, stop,
    lost: () => `made again because the simulator missed them: ${phone.lost()} touches, ${lost} swipes` };
}

/** Opens DOMUS once for a whole file, and gives back what each check is written with. */
export function iphone({ installed }) {
  const where = `${process.env.IPHONE_IS ?? 'iPhone'}, ${installed ? 'installed app' : 'Safari'}`;
  const failures = [];
  let domus;
  const told = (name, error) => failures.push(`${name}: ${String(error.message).split('\n').slice(0, 12).join(' ')}`);

  before(async () => {
    try { domus = await begin(installed); } catch (error) { told('DOMUS did not open', error); throw error; }
  }, { timeout: 30 * 60000 });

  after(async () => {
    console.log(domus?.lost() ?? 'nothing was tried');
    // On GitHub, so that it can be read without opening the whole log.
    if (process.env.GITHUB_ACTIONS && failures.length) console.log(`::error title=${where.replaceAll(',', '%2C')}::${failures.join('\n').slice(0, 60000).replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
    await domus?.stop();
  }, { timeout: 120000 });

  return (name, ask) => test(name, { timeout: 12 * 60000 }, async () => {
    const picture = `${installed ? 'app' : 'safari'}-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`;
    try {
      await ask(domus);
      if (process.env.PICTURES) await domus.phone.shot(picture);
    } catch (error) {
      told(name, error);
      await domus.phone.shot(picture).catch(() => {});
      // Whatever went wrong must not reach the next check.
      await domus.reopen().catch(() => {});
      throw error;
    }
  });
}
