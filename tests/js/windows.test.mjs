// Going back closes the window on top, and leaves nothing behind.
//
// The history here is a list of steps, as in a browser: going to an address or
// adding a step forgets the ones ahead, and moving along it is announced later.

import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const { windowsOf } = await import('../../app/src/core/windows.js');

beforeEach(() => { mock.timers.enable({ apis: ['setTimeout', 'Date'] }); });
afterEach(() => { mock.timers.reset(); });

// Somebody touching the page of the last browser made.
let touch;
// The names of what the page hears of one touch, when Safari or another browser
// has just drawn `swiped` by itself.
let swiped;
const A_TOUCH = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'mouseup', 'click'];

function browser(steps = [{ hash: '#/movements', state: null }], takes = 5) {
  const listeners = [];
  /** Returns whether everybody heard of it, and it did what it usually does. */
  const tell = (name, more = {}) => {
    let stopped = false; let prevented = false;
    const event = { detail: 1, ...more, stopImmediatePropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; } };
    for (const [wanted, listener] of [...listeners]) if (wanted === name && !stopped) listener(event);
    return !stopped && !prevented;
  };
  let at = steps.length - 1;
  swiped = false;
  const arrive = () => tell('popstate', { hasUAVisualTransition: swiped });
  touch = () => tell('click');
  const page = {
    GestureEvent: class {},
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (timer) => clearTimeout(timer),
    addEventListener: (name, listener) => listeners.push([name, listener]),
    history: {
      get state() { return steps[at].state; },
      pushState(state, _, href = page.location.href) {
        steps.splice(at + 1, Infinity, { hash: new URL(href).hash, state });
        at += 1;
      },
      go(count) {
        setTimeout(() => {
          if (!steps[at + count]) return;
          at += count;
          arrive();
        }, takes);
      },
    },
    location: {
      get href() { return `http://domus/${steps[at].hash}`; },
      set hash(hash) {
        steps.splice(at + 1, Infinity, { hash, state: null });
        at += 1;
        arrive();
      },
      replace(hash) {
        steps[at] = { hash, state: null };
        arrive();
      },
    },
  };
  return {
    page,
    tell,
    back: () => page.history.go(-1),
    // Which page, how many windows its step says, and how far one can go back.
    where: () => [steps[at].hash, steps[at].state?.windows ?? 0, at],
  };
}
const settled = () => { for (let i = 0; i < 6; i += 1) mock.timers.tick(100); };

/** A window as Dialog has it: asked to close it does, unless told to ask. */
function open(windows, { asks = false, touched = true } = {}) {
  if (touched) touch();
  const one = { open: true, asked: 0 };
  one.close = () => {
    if (!one.open) return;
    one.open = false;
    one.gone();
  };
  one.gone = windows.opened(() => {
    one.asked += 1;
    if (!asks) one.close();
  });
  return one;
}

test('back closes the window and stays on the page', () => {
  const { page, back, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  assert.deepEqual(where(), ['#/movements', 1, 1]);
  back();
  settled();
  assert.equal(one.open, false);
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('a window closed by hand takes its step with it', () => {
  const { page, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  one.close();
  settled();
  assert.equal(one.asked, 0, 'nobody went back');
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('of two windows back closes the one on top', () => {
  const { page, back, where } = browser();
  const windows = windowsOf(page);
  const under = open(windows);
  settled();
  const over = open(windows);
  settled();
  back();
  settled();
  assert.deepEqual([under.open, over.open], [true, false]);
  assert.deepEqual(where(), ['#/movements', 1, 1]);
  back();
  settled();
  assert.equal(under.open, false);
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('one that would rather stay is still there, and so is its step', () => {
  const { page, back, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows, { asks: true });
  settled();
  back();
  // The question it asks is a window as well.
  mock.timers.tick(10);
  const question = open(windows);
  settled();
  assert.deepEqual([one.asked, one.open, question.open], [1, true, true]);
  assert.deepEqual(where(), ['#/movements', 2, 2]);
  back(); // of the question: no answer is staying
  settled();
  assert.deepEqual([one.asked, one.open, question.open], [1, true, false]);
  assert.deepEqual(where(), ['#/movements', 1, 1]);
  one.close();
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('both closed together take both steps', () => {
  const { page, where } = browser();
  const windows = windowsOf(page);
  const [one, two] = [open(windows), open(windows)];
  settled();
  assert.deepEqual(where(), ['#/movements', 2, 2]);
  two.close();
  one.close();
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('one window giving way to another is one step', () => {
  const { page, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  one.close();
  open(windows);
  settled();
  assert.deepEqual(where(), ['#/movements', 1, 1]);
});

test('to another page from a window that has just closed', () => {
  const { page, back, where } = browser([
    { hash: '#/stats', state: null }, { hash: '#/movements', state: null }]);
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  one.close();
  windows.go('#/settings');
  settled();
  assert.deepEqual(where(), ['#/settings', 0, 2]);
  back();
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 1]);
});

test('a step left over is walked past', () => {
  const { page, back, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  one.close();
  page.location.hash = '#/settings'; // a link, not through go()
  settled();
  back();
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('loaded again with a window open: it is gone, and its step too', () => {
  const { page, where } = browser([
    { hash: '#/movements', state: null }, { hash: '#/movements', state: { windows: 1 } }]);
  windowsOf(page);
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 0]);
});

test('a step that never arrives does not stop the next window', () => {
  const { page, where } = browser([{ hash: '#/movements', state: { windows: 1 } }]);
  const windows = windowsOf(page);
  mock.timers.tick(100); // it goes back, and there is nothing to go back to
  open(windows);
  open(windows);
  for (let i = 0; i < 15; i += 1) mock.timers.tick(100);
  assert.deepEqual(where(), ['#/movements', 2, 1]);
});

const SLOW = 1500; // a phone with a great deal else to do

test('a step that arrives very late does not close the window opened meanwhile', () => {
  const { page, back, where } = browser(undefined, SLOW);
  const windows = windowsOf(page);
  const one = open(windows);
  mock.timers.tick(100);
  one.close();
  mock.timers.tick(100);
  const two = open(windows);
  for (let i = 0; i < 40; i += 1) mock.timers.tick(100);
  assert.deepEqual([two.open, two.asked], [true, 0]);
  assert.deepEqual(where(), ['#/movements', 1, 1]);

  back();
  for (let i = 0; i < 20; i += 1) mock.timers.tick(100);
  assert.equal(two.open, false, 'and somebody going back still does');
});

test('nor is it taken back twice, which would leave the page', () => {
  const { page, where } = browser(
    [{ hash: '#/stats', state: null }, { hash: '#/movements', state: null }], SLOW);
  const one = open(windowsOf(page));
  mock.timers.tick(100);
  one.close();
  for (let i = 0; i < 200; i += 1) mock.timers.tick(100);
  assert.deepEqual(where(), ['#/movements', 0, 1]);
});

// Safari walks past a step added when nobody had touched the page for ten
// seconds, and past the page under it as well.
test('further back than one step is still only the window', () => {
  const { page, where } = browser(
    [{ hash: '#/stats', state: null }, { hash: '#/movements', state: null }]);
  const windows = windowsOf(page);
  const one = open(windows, { asks: true });
  const seen = [];
  page.addEventListener('popstate', () => seen.push(where()[0]));
  settled();
  page.history.go(-2);
  settled();
  assert.deepEqual([one.open, one.asked], [true, 1]);
  assert.deepEqual(where().slice(0, 2), ['#/movements', 1]);
  assert.deepEqual(seen, ['#/movements'], 'and the page never hears of the other one');

  one.close();
  settled();
  assert.deepEqual(where().slice(0, 2), ['#/movements', 0]);
});

test('to another page on purpose with a window open', () => {
  const { page, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows);
  settled();
  windows.go('#/stats');
  settled();
  assert.equal(one.open, false);
  assert.equal(where()[0], '#/stats');
});

test('a step is added only when somebody has just touched the page', () => {
  const { page, back, where } = browser();
  const windows = windowsOf(page);
  const one = open(windows, { asks: true });
  settled();
  assert.deepEqual(where(), ['#/movements', 1, 1]);

  mock.timers.tick(12000); // reading, or thinking
  back();
  settled();
  assert.equal(one.asked, 1);
  assert.deepEqual(where(), ['#/movements', 0, 0], 'not yet: Safari would not count it');

  touch();
  settled();
  assert.deepEqual(where(), ['#/movements', 1, 1]);
});

test('a window that opens long after the touch waits for the next one', () => {
  const { page, where } = browser();
  const windows = windowsOf(page);
  open(windows, { touched: false });
  settled();
  assert.deepEqual(where(), ['#/movements', 0, 0]);
  touch();
  settled();
  assert.deepEqual(where(), ['#/movements', 1, 1]);
});

test('a browser that allows no more steps leaves the window as it was', () => {
  const { page } = browser();
  page.history.pushState = () => { throw new Error('too many'); };
  const one = open(windowsOf(page));
  settled();
  assert.equal(one.open, true);
});

// For three seconds after such a swipe an iPhone shows its picture of the other
// page, and the window under it feels the touches.
function swipedAway({ swipe = true, safari = true } = {}) {
  const made = browser([{ hash: '#/stats', state: null }, { hash: '#/movements', state: null }]);
  if (!safari) delete made.page.GestureEvent;
  const windows = windowsOf(made.page);
  const one = open(windows, { asks: true });
  const heard = [];
  for (const name of A_TOUCH) made.page.addEventListener(name, () => heard.push(name));
  settled();
  swiped = swipe;
  made.page.history.go(-2);
  settled();
  /** What the app hears of a finger that comes down, and goes up `held` later. */
  const finger = (held = 0) => {
    heard.length = 0;
    const did = made.tell('pointerdown');
    mock.timers.tick(held);
    return [did && A_TOUCH.slice(1).every((name) => made.tell(name)), heard.length];
  };
  return { ...made, windows, one, heard, finger };
}

test('a touch on the picture of another page is for nobody', () => {
  const { one, finger } = swipedAway();
  assert.deepEqual([one.open, one.asked], [true, 1]);
  assert.deepEqual(finger(), [false, 0]);
  mock.timers.tick(2500); // 3.1 seconds from the swipe
  assert.deepEqual(finger(), [false, 0], 'up to the end');
  mock.timers.tick(500);
  assert.deepEqual(finger(), [true, A_TOUCH.length], 'and then the page feels again');
});

test('nor is one that began on the picture and ends after it', () => {
  const { finger } = swipedAway();
  assert.deepEqual(finger(5000), [false, 0]);
  assert.deepEqual(finger(), [true, A_TOUCH.length]);
});

test('a key pressed meanwhile is for the page', () => {
  const { tell, finger, heard } = swipedAway();
  finger();
  assert.equal(tell('click', { detail: 0 }), true);
  assert.deepEqual(heard, ['click']);
});

test('without a picture every touch counts at once', () => {
  assert.deepEqual(swipedAway({ swipe: false }).finger(), [true, A_TOUCH.length], 'the back button');
  assert.deepEqual(swipedAway({ safari: false }).finger(), [true, A_TOUCH.length], 'a browser that takes it away at once');

  // A swipe that only closes the window: the page under it is the one drawn.
  const { page, back, tell } = browser();
  const one = open(windowsOf(page));
  settled();
  swiped = true;
  back();
  settled();
  assert.equal(one.open, false);
  assert.equal(A_TOUCH.every((name) => tell(name)), true);
});
