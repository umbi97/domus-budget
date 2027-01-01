import './styles/app.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { whenBlocked } from './core/db.js'
import { getLanguage } from './core/i18n.js'
import { watchLeaving, whenFree } from './core/unsaved.js'
import { keepFieldInSight } from './lib/keyboard'
import { Onboarding, OpenElsewhere } from './screens/Onboarding'
import { loadBudget } from './state/budget'
import { loadDraft } from './state/draft'
import { startEngine } from './state/engine'
import { loadInbox } from './state/inbox'
import { held, refresh } from './state/replica'
import { startTheme } from './state/theme'

declare global {
  interface Window {
    __appBooted?: boolean
    __whenFree?: (reload: () => void) => void
  }
}

async function start() {
  // Tells public/boot.js that every module was found and has begun to run.
  // Whatever keeps this line from running is what that file is there to repair.
  window.__appBooted = true
  // And that an update can wait until nobody is in the middle of something.
  window.__whenFree = whenFree
  watchLeaving()
  document.documentElement.lang = getLanguage()!
  startTheme()
  keepFieldInSight()
  // Asks the browser not to clear the app, or entries still to be sent, when it
  // runs short of space.
  navigator.storage?.persist?.().catch(() => {})

  const root = createRoot(document.getElementById('root')!)
  whenBlocked(() => root.render(<StrictMode><OpenElsewhere /></StrictMode>))
  const budget = await loadBudget()
  if (!budget) {
    root.render(<StrictMode><Onboarding /></StrictMode>)
    return
  }
  // What is on this device first, and all of it: no server is waited for.
  await refresh()
  await Promise.all([loadDraft(held()), loadInbox(budget)])
  root.render(<StrictMode><App /></StrictMode>)
  startEngine(budget)
}

start()
