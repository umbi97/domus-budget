import { refreshSession } from '../core/pairing.js'
import { catchUp, materializeDue } from '../core/recurring.js'
import { startSyncLoop, stopSyncLoop, syncEvents } from '../core/sync.js'
import { reload, whenFree } from '../core/unsaved.js'
import { debounce, todayIso } from '../core/util.js'
import { loadBudget } from './budget'
import { loadLastSync } from './connection'
import { startInbox } from './inbox'
import { refresh } from './replica'
import type { Budget } from './types'

const NEW_DAY_CHECK = 15 * 60 * 1000

/** What runs behind the screens, for as long as the app is open. */
export async function startEngine(budget: Budget) {
  loadLastSync()

  // A sync brings its rows in bursts: one redraw for each burst. A repetition
  // pulled from another device may be due, so those are written first.
  syncEvents.addEventListener('data', debounce(async () => {
    await materializeDue()
    await refresh()
  }, 300))

  // An app left open does not notice midnight by itself: the sync answers to
  // changes in the data, not in the date.
  let day = todayIso()
  const onNewDay = async () => {
    if (todayIso() === day) return
    day = todayIso()
    await catchUp()
    await refresh()
  }
  window.setInterval(onNewDay, NEW_DAY_CHECK)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) onNewDay()
  })

  // A code revoked or changed is noticed here rather than on the first refused
  // write. A server that does not answer is ordinary, and changes nothing.
  refreshSession(budget).then(async (outcome) => {
    // As it is until then: another role would take a form from under somebody.
    if (outcome === 'changed') return whenFree(reload)
    if (outcome === 'revoked') stopSyncLoop()
    await loadBudget()
  })

  startInbox()
  startSyncLoop()
  if (await catchUp()) await refresh()
}
