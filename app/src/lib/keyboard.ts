/** Keeps the field somebody is typing in above the keyboard of an iPhone.

    Going from a field of words to one of figures changes the keyboard under the
    page. An app on the Home Screen is then moved to the right place and, an
    instant later, part of the way back, which leaves the field behind the keys.
    Scrolling the page moves it again; scrollIntoView has no effect there.

    Only when the keyboard changes: whoever scrolls away from the field on
    purpose is left alone. */
export function keepFieldInSight() {
  const view = window.visualViewport
  if (!view || !('standalone' in navigator)) return
  const MARGIN = 12
  let settled = 0
  view.addEventListener('resize', () => {
    window.clearTimeout(settled)
    settled = window.setTimeout(() => {
      const field = document.activeElement
      if (!field?.matches('input, textarea, select') || view.scale !== 1) return
      // Safari counts these from the top of what is in sight, keyboard included.
      const { top, bottom } = field.getBoundingClientRect()
      if (bottom > view.height) window.scrollBy(0, bottom - view.height + MARGIN)
      else if (top < 0) window.scrollBy(0, top - MARGIN)
    }, 200)
  })
}
