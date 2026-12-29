import { useSyncExternalStore } from 'react'
import { getMeta, setMeta } from '../core/db.js'
import { leftOver, rungOf } from '../core/connection.js'
import { syncEvents } from '../core/sync.js'
import { nowIso } from '../core/util.js'
import { refresh } from './replica'

export type Rung =
  | 'idle' | 'offline' | 'unreachable' | 'waiting' | 'syncing' | 'synced'
  | 'refused' | 'revoked' | 'code'

export interface Connection {
  rung: Rung
  /** Entries still to be sent, and entries the server did not take. */
  pending: number
  refused: number
  /** The part of those two that the rung does not already say. */
  also: { pending: number; refused: number }
  /** When this device was last in step with the server. */
  syncedAt: string | null
}

let now: Connection = {
  rung: 'idle', pending: 0, refused: 0, also: { pending: 0, refused: 0 }, syncedAt: null,
}
const listeners = new Set<() => void>()
const IN_STEP = new Set(['synced', 'read_only', 'conflict'])
const SYNCED_AT = 'synced_at'

function change(patch: Partial<Connection>) {
  now = { ...now, ...patch }
  listeners.forEach((listener) => listener())
}

let quiet = 0
syncEvents.addEventListener('state', async (event) => {
  const { state, pending, refused } = (event as CustomEvent).detail
  window.clearTimeout(quiet)
  const next = {
    rung: rungOf({ state, pending, refused }) as Rung,
    pending,
    refused,
    also: leftOver({ state, pending, refused }),
  }
  if (IN_STEP.has(state)) {
    const syncedAt = nowIso()
    setMeta(SYNCED_AT, syncedAt)
    // The very first time, what arrived is shown before saying that it has: up
    // to date over an empty budget would send somebody to fill it in again.
    if (!now.syncedAt) await refresh()
    change({ ...next, syncedAt })
  } else if (state === 'syncing' && !pending && now.rung !== 'idle') {
    // The regular look every half minute, with nothing to send. Worth showing
    // only if it takes long enough to be noticed.
    quiet = window.setTimeout(() => change(next), 800)
  } else {
    change(next)
  }
})

export async function loadLastSync() {
  const syncedAt = await getMeta(SYNCED_AT)
  if (syncedAt && !now.syncedAt) change({ syncedAt })
}

export function useConnection(): Connection {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => now,
  )
}
