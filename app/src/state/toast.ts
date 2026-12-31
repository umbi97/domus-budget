import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { hold } from '../core/unsaved.js'

export interface Toast {
  id: number
  message: string
  kind: 'ok' | 'err'
  action?: { label: string; fn: () => void }
}

let toasts: Toast[] = []
let last = 0
const listeners = new Set<() => void>()
// The way back is only there for as long as the message is.
hold(() => toasts.length > 0)

function change(next: Toast[]) {
  toasts = next
  listeners.forEach((listener) => listener())
}

export function dismiss(id: number) {
  change(toasts.filter((one) => one.id !== id))
}

/** Says something without asking for anything: the entry is already filed, and
    this is the receipt, sometimes with the way back. */
export function toast(message: string, kind: Toast['kind'] = 'ok', action?: Toast['action']) {
  last += 1
  const id = last
  change([...toasts, { id, message, kind, action }].slice(-3))
  window.setTimeout(() => dismiss(id), action ? 7000 : 4200)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/* An open dialog covers the page and everything on it is out of reach, an Undo
   as well. So each dialog has a dock of its own, and what there is to say is
   shown in the one on top. */
let docks: symbol[] = []

function stack(next: symbol[]) {
  docks = next
  listeners.forEach((listener) => listener())
}

const NONE: Toast[] = []

export function useToasts(): Toast[] {
  const [dock] = useState(() => Symbol('dock'))
  useLayoutEffect(() => {
    stack([...docks, dock])
    return () => stack(docks.filter((one) => one !== dock))
  }, [dock])
  return useSyncExternalStore(subscribe, () => (docks[docks.length - 1] === dock ? toasts : NONE))
}
