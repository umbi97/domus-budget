import { useEffect, useState, useSyncExternalStore } from 'react'
import { getMeta, setMeta } from '../core/db.js'
import { awayAfter, leftOver, rungOf } from '../core/connection.js'
import { syncEvents } from '../core/sync.js'
import { whenStill } from '../core/unsaved.js'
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
  /** The server does not answer, or takes so long that it may well not. */
  away: boolean
}

let now: Connection = {
  rung: 'idle', pending: 0, refused: 0, also: { pending: 0, refused: 0 }, syncedAt: null, away: false,
}
const listeners = new Set<() => void>()
const IN_STEP = new Set(['synced', 'read_only', 'conflict'])
const SYNCED_AT = 'synced_at'

function change(patch: Partial<Connection>) {
  now = { ...now, ...patch }
  listeners.forEach((listener) => listener())
}

/** A computer that is switched off refuses nothing: the request is given up on only
    after a minute, and by then whoever asked has put the phone away. */
const PATIENCE = 3000

let quiet = 0
let patience = 0
syncEvents.addEventListener('state', async (event) => {
  const { state, pending, refused } = (event as CustomEvent).detail
  window.clearTimeout(quiet)
  window.clearTimeout(patience)
  if (state === 'syncing') patience = window.setTimeout(() => change({ away: true }), PATIENCE)
  else change({ away: awayAfter(now.away, state) })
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

/** Long enough for the second attempt: back from another app, the first one is a
    request that was cut off by leaving, and fails. */
const SURE = 1000

/** Whether to say that the server does not answer. What says so moves the rest of
    the screen, so it comes and goes only when nobody is touching it. */
export function useAway(): boolean {
  const { away } = useConnection()
  const [said, say] = useState(away)
  useEffect(() => {
    if (away === said) return
    let wanted = true
    const timer = window.setTimeout(
      () => whenStill(() => { if (wanted) say(away) }), away ? SURE : 0)
    return () => {
      wanted = false
      window.clearTimeout(timer)
    }
  }, [away, said])
  return said
}
