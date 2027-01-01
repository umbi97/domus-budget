// What somebody would lose if the page went away now.
//
// The app loads itself again when it is updated, and when the code of this
// device gets another role. Neither can wait for ever, and neither is worth an
// amount half typed. So whatever is open says so here, and a reload that can
// wait does, until nothing is.

const EVERY = 1000;

/** @type {Set<{ busy: () => boolean, losing: () => boolean }>} */
const holds = new Set();

/**
 * Says that something is open, until the function returned is called.
 * @param {() => boolean} busy whether the page has to stay as it is
 * @param {() => boolean} [losing] whether something would be lost with it
 * @returns {() => void}
 */
export function hold(busy, losing = () => false) {
  const one = { busy, losing };
  holds.add(one);
  return () => { holds.delete(one); };
}

// Fields that belong to nobody in particular, like a search: with something in
// it and the cursor still there, somebody is typing.
function isTyping() {
  const field = globalThis.document?.activeElement;
  return !!field && /^(INPUT|TEXTAREA)$/.test(field.tagName)
    && !/^(checkbox|radio|button|file)$/.test(field.type) && !!field.value;
}

export const isFree = () => !isTyping() && ![...holds].some((one) => one.busy());
export const isLosing = () => [...holds].some((one) => one.losing());

// Nobody has touched the page yet: it can be loaded again without anybody
// noticing. An update is usually found in the first second.
let untouched = true;

/**
 * Runs `action` as soon as nothing is open: at once if nobody has touched the
 * page yet, otherwise after two looks in a row, because between one window and
 * the next there is a moment with none.
 * @param {() => void} action
 */
export function whenFree(action) {
  if (untouched && isFree()) {
    action();
    return;
  }
  let before = false;
  const look = () => {
    const now = isFree();
    if (now && before) {
      action();
      return;
    }
    before = now;
    setTimeout(look, EVERY);
  };
  setTimeout(look, EVERY);
}

/** Long enough between one key of the pad and the next. */
const STILL = 4000;
let touchedAt = -Infinity;

/**
 * Runs `action` once nobody has touched the page for a moment: for what comes by
 * itself and moves what is on the screen, from under a finger on its way down.
 * @param {() => void} action
 */
export function whenStill(action) {
  if (Date.now() - touchedAt >= STILL) action();
  else setTimeout(() => whenStill(action), EVERY);
}

let leaving = false;

/** Loads the page again because somebody asked for something that takes it: what
    is on the screen has just been used, not lost. */
export function reload() {
  leaving = true;
  location.reload();
}

/** Closing the tab is not ours to stop, but a browser on a computer can ask. */
export function watchLeaving(page = window) {
  const touch = () => {
    untouched = false;
    touchedAt = Date.now();
  };
  for (const name of ['pointerdown', 'keydown']) page.addEventListener(name, touch, { capture: true });
  page.addEventListener('beforeunload', (event) => {
    if (!leaving && isLosing()) event.preventDefault();
  });
}
