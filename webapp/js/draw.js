// Drawing a screen, and leaving it alone while somebody is typing in it.
//
// Every screen reads the database before it can draw, so a drawing takes a
// moment, and a second one can start before the first has finished: closing a
// sheet asks for one while the save behind it asks for another, or a sync comes
// in. When each of them emptied the screen first and filled it at the end, both
// filled it, and the page appeared twice.

const latest = new WeakMap();

/**
 * Draws `container` with `render(page, redraw)`, off screen, and swaps the
 * result in only if nothing newer was asked for in the meantime.
 *
 * `render` appends to `page`, which is not in the document yet, and keeps
 * `redraw` for whenever it has to be drawn again. The swap is a single step, so
 * the page neither flashes empty nor loses its scroll position.
 */
export async function draw(container, render) {
  const turn = {};
  latest.set(container, turn);
  const page = document.createDocumentFragment();
  try {
    await render(page, () => draw(container, render));
  } catch (error) {
    // Not the previous screen under the new one's name.
    if (latest.get(container) === turn) container.replaceChildren();
    throw error;
  }
  if (latest.get(container) !== turn) return;
  container.replaceChildren(page);
}

const TEXT_FIELD = 'input:not([type=checkbox]):not([type=radio]), textarea';

/**
 * Whether redrawing `view` now would take something away from whoever is using
 * it: a field they are in, or text they typed and have not saved.
 *
 * Returns the question as a function, to be asked at the moment of redrawing.
 */
export function watchTyping(view) {
  const touched = new Set();
  view.addEventListener('input', (event) => {
    if (event.target.matches(TEXT_FIELD)) touched.add(event.target);
  });
  return () => {
    for (const input of touched) {
      // Replaced by a redraw, or back to what it was drawn with.
      if (!view.contains(input) || input.value === input.defaultValue) {
        touched.delete(input);
      }
    }
    const focused = document.activeElement;
    return touched.size > 0 || (!!focused && view.contains(focused)
      && focused.matches(`${TEXT_FIELD}, select`));
  };
}
