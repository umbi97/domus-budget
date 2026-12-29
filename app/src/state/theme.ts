import { useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'

/* public/boot.js reads the same key, before anything is drawn. */
const KEY = 'theme'
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function stored(): Theme {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

let theme = stored()

/** The bar the phone draws around the app continues the app's own header. */
function paint() {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  const color = getComputedStyle(root).getPropertyValue('--panel').trim()
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', color)
}

export function setTheme(next: Theme) {
  theme = next
  try {
    if (next === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch { /* not kept; this visit still honours it */ }
  paint()
  listeners.forEach((listener) => listener())
}

export function startTheme() {
  paint()
  dark.addEventListener('change', paint)
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => theme,
  )
}
