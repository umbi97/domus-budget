import { useSyncExternalStore } from 'react'
import { windows } from './windows'

/* Names in the address are identifiers, not labels: they stay as they have
   always been, because phones have this app on the home screen and the service
   worker answers every one of them with the same page. */
export const ROUTES = ['add', 'movements', 'stats', 'investments', 'settings', 'help'] as const
export type Route = (typeof ROUTES)[number]

function current(): Route {
  const name = location.hash.replace(/^#\/?/, '')
  return ROUTES.find((route) => route === name) ?? 'add'
}

export function go(route: Route) {
  if (current() === route) window.scrollTo(0, 0)
  else windows.go(`#/${route}`)
}

export function useRoute(): Route {
  return useSyncExternalStore((listener) => {
    window.addEventListener('hashchange', listener)
    return () => window.removeEventListener('hashchange', listener)
  }, current)
}
