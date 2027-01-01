// Going back closes the window on top, and only that.
//
// A window is drawn over a page that has one address, so going back used to
// leave the page and take the window with it. Each open window is therefore one
// step of the browser's history, with the same address: going back takes that
// step away and the window is asked to close. Closed in any other way, its step
// is taken back too, or the next time somebody went back nothing would happen.
//
// Safari walks past the steps a page adds while nobody is touching it, and past
// the page they belong to. So a step is added right after a touch or a key, and
// if going back still lands on another page, the page is put back before anybody
// draws the other one: it would take the window away, with what is typed in it.
//
// After such a swipe an iPhone goes on showing its picture of the other page for
// three seconds, and the touches go to the window nobody can see. Until the
// picture has gone they are not for it, and nothing hears of them.
//
// The state of a step says how many windows are open there, so the history can
// always be put in agreement with the screen, whatever happened in between.

const DEPTH = 'windows';

/** Long enough for a window that has been asked to close to have done it, or for
    the question it asks instead to be open. */
const SETTLES = 60;
/** A step that never arrives must not keep the next ones from working. */
const LOST = 1000;
/** But it may only be late, on a phone with a great deal else to do. */
const LATE = 10000;
/** Safari counts ten seconds from the last touch. */
const RECENT = 5000;
/** Between 2.7 and 3.3 seconds, on iOS 26 and 27. */
const PICTURE = 3500;
/** Everything a finger does to a page, except moving it. */
const TOUCHES = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchend', 'click'];

/** @param {Window} page */
export function windowsOf(page) {
  /** @type {(() => void)[]} */
  const open = [];
  let due = 0;
  let travelling = 0;
  /** How many windows there are where the step given up as lost was going. */
  let late = -1;
  let touched = -Infinity;
  /** Until when what is on the glass is not this page. */
  let hidden = -Infinity;
  // Nobody else has these.
  const isSafari = !!(/** @type {any} */ (page).GestureEvent);
  /** Whether the finger came down on the picture. */
  let onPicture = false;
  /** The page the windows are over. */
  let under = '';
  const here = () => page.history.state?.[DEPTH] ?? 0;

  function settle() {
    due = 0;
    if (travelling) return; // looked at again on arrival
    const extra = here() - open.length;
    if (extra > 0) {
      if (late >= 0) return; // asked for already: twice would leave the page
      const to = open.length;
      travelling = page.setTimeout(() => {
        travelling = 0;
        late = to;
        page.setTimeout(() => { late = -1; }, LATE);
        soon();
      }, LOST);
      page.history.go(-extra);
      return;
    }
    if (Date.now() - touched > RECENT) return; // added at the next touch
    try {
      for (let depth = here() + 1; depth <= open.length; depth += 1) {
        page.history.pushState({ [DEPTH]: depth }, '');
      }
    } catch { /* a browser allows so many in half a minute: going back leaves the page again */ }
  }
  function soon() {
    if (!due) due = page.setTimeout(settle, SETTLES);
  }

  for (const name of ['click', 'keydown']) {
    page.addEventListener(name, () => {
      touched = Date.now();
      if (here() < open.length) soon();
    }, { capture: true });
  }

  for (const name of TOUCHES) {
    page.addEventListener(name, (event) => {
      if (name === 'pointerdown') onPicture = Date.now() < hidden;
      // A click with no finger or mouse in it comes from the keyboard.
      if (!onPicture || (name === 'click' && !event.detail)) return;
      event.preventDefault(); // no field takes the cursor, no keyboard comes up
      event.stopImmediatePropagation();
    }, { capture: true, passive: false });
  }

  page.addEventListener('popstate', (event) => {
    if (open.length && page.location.href !== under) {
      try {
        page.history.pushState({ [DEPTH]: 0 }, '', under);
      } catch { /* as above */ }
      // Only a swipe has a picture, and says so: a button has none. Other browsers
      // take theirs away at once.
      if (event.hasUAVisualTransition && isSafari) hidden = Date.now() + PICTURE;
    }
    const ours = travelling;
    if (ours) {
      page.clearTimeout(ours);
      travelling = 0;
    } else if (here() === late) late = -1;
    else if (here() < open.length) open[open.length - 1]();
    soon();
  });
  soon(); // steps left from before the page was loaded again

  return {
    /**
     * A window has opened. Returns what to call once it is gone.
     * @param {() => void} close asks it to close: it may well not
     */
    opened(close) {
      if (!open.length) under = page.location.href;
      open.push(close);
      soon();
      return () => {
        open.splice(open.indexOf(close), 1);
        soon();
      };
    },
    /** To another page of the app. A step nobody needs any more becomes it. */
    go(hash) {
      under = new URL(hash, page.location.href).href;
      if (here() > 0 && !open.length) page.location.replace(hash);
      else page.location.hash = hash;
    },
  };
}
