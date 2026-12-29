import './styles/app.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { getLanguage } from './core/i18n.js'
import { Onboarding } from './screens/Onboarding'
import { loadBudget } from './state/budget'
import { startEngine } from './state/engine'
import { refresh } from './state/replica'
import { startTheme } from './state/theme'

declare global {
  interface Window { __appBooted?: boolean }
}

async function start() {
  // Tells public/boot.js that every module was found and has begun to run.
  // Whatever keeps this line from running is what that file is there to repair.
  window.__appBooted = true
  document.documentElement.lang = getLanguage()!
  startTheme()
  // Asks the browser not to clear the app, or entries still to be sent, when it
  // runs short of space.
  navigator.storage?.persist?.().catch(() => {})

  const root = createRoot(document.getElementById('root')!)
  const budget = await loadBudget()
  if (!budget) {
    root.render(<StrictMode><Onboarding /></StrictMode>)
    return
  }
  // What is on this device first, and all of it: no server is waited for.
  await refresh()
  root.render(<StrictMode><App /></StrictMode>)
  startEngine(budget)
}

start()
