import { useSyncExternalStore } from 'react'
import { activeBudget } from '../core/db.js'
import type { Budget } from './types'

let budget: Budget | null = null
const listeners = new Set<() => void>()

/** Switching budgets, or being given another role, loads the page again. What
    can change under a running screen is the name, or a code being revoked. */
export async function loadBudget(): Promise<Budget | null> {
  budget = (await activeBudget()) as Budget | null
  listeners.forEach((listener) => listener())
  return budget
}

export function useBudget(): Budget {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => budget,
  )!
}

/** Whether this device's code lets it write. The guard that counts is in
    putLocal; this decides what is worth showing. */
export const useCanEdit = () => useBudget().role === 'editor'
