import { useMemo, useSyncExternalStore } from 'react'
import { activeBudget, getMeta, setMeta } from '../core/db.js'
import { getCurrency, t } from '../core/i18n.js'
import {
  decide, empty, MOST_KEPT, noticesIn, putOff, received, restored, toTell, undo, type Inbox,
} from '../core/inbox.js'
import { paymentsIn, type Payment } from '../core/notice.js'
import { syncEvents } from '../core/sync.js'
import { whenStill } from '../core/unsaved.js'
import { nowIso } from '../core/util.js'
import { held, useReplica } from './replica'
import type { Budget } from './types'

/* Payments this phone was notified of, waiting for somebody to decide. What they
   say is in core/notice.js and what becomes of them in core/inbox.js. Here is
   keeping them on this device, and asking the server for more. */

const KEY = 'inbox'

/** As it is kept, and as the screens have it: one that has just arrived can have
    to wait a moment before it is shown. */
let inbox: Inbox = empty()
let shown = inbox
/** What every device calls this budget. */
let name = ''
const listeners = new Set<() => void>()

/** Read before the first screen is drawn, like everything else. */
export async function loadInbox({ remote_uid, key }: Budget) {
  name = remote_uid ?? key
  try {
    inbox = restored(await getMeta(KEY))
    shown = inbox
  } catch {
    // The server still has what nobody decided about.
  }
}

function show() {
  shown = inbox
  listeners.forEach((listener) => listener())
}

// One at a time, and always the last: the one before may still be on its way.
let writing = Promise.resolve()
function keep(next: Inbox) {
  inbox = next
  writing = writing.then(() => setMeta(KEY, inbox)).catch(() => {
    // No room on the device: they are still here for as long as the app is open.
  })
}

function change(next: Inbox) {
  keep(next)
  show()
}

const useInbox = () => useSyncExternalStore((listener) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}, () => shown)

/* --- the payments ----------------------------------------------------------- */

const isIn = (id: string) => held().transactions.some((row) => row.id === id)

/** What nobody has decided about yet, in the order it came. One that somebody
    added on another phone is in the ledger already. */
export function usePayments(): Payment[] {
  const { waiting } = useInbox()
  const { transactions } = useReplica()
  return useMemo(() => {
    if (!waiting.length) return []
    const there = new Set(transactions.map((row) => row.id))
    return paymentsIn(waiting, name, getCurrency()).filter((one) => !there.has(one.id))
  }, [waiting, transactions])
}

export const later = (payment: Payment) => change(putOff(inbox, payment))

/** It is in the ledger, or it is not to be. Returns the way back. */
export function settle(payment: Payment): () => void {
  const before = inbox
  change(decide(inbox, payment))
  return () => change(undo(inbox, payment, before))
}

/* --- the file of the shortcut -------------------------------------------------- */

/** Whether its payments can be told apart here. A page that came over http has not
    got what it takes, and does not open without its server anyway. */
export const canTakeKept = !!globalThis.crypto?.subtle

/** Takes the payments the shortcut has kept on this phone, with no need for the
    server. How many there are, and of those how many nobody had been asked about,
    or null if it is another file. */
export async function takeKept(file: File): Promise<{ all: number; fresh: number } | null> {
  if (file.size > MOST_KEPT) return null
  const notices = await noticesIn(await file.text(), nowIso())
  if (!notices) return null
  const own = getCurrency()
  const count = ({ waiting }: Inbox) => paymentsIn(waiting, name, own).length
  const before = count(inbox)
  change(received(inbox, { waiting: notices, heard_at: null }, [], { budget: name, own, here: isIn }))
  return { all: notices.length, fresh: count(inbox) - before }
}

/* --- the server -------------------------------------------------------------- */

class Answer extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`) }
}

async function ask(budget: Budget, path: string, body: object, keepalive = false) {
  const response = await fetch(new URL(path, budget.base_url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${budget.token}` },
    body: JSON.stringify(body),
    keepalive,
  })
  if (!response.ok) throw new Answer(response.status)
  return response.json()
}

// One after the other: an exchange that found this off while it is being turned
// off would turn it on again.
let talking: Promise<unknown> = Promise.resolve()
function inTurn<T>(talk: () => Promise<T>): Promise<T> {
  const turn = talking.then(talk)
  talking = turn.catch(() => {})
  return turn
}

const openKey = (budget: Budget, had: { key?: string; box?: string } = {}): Promise<{ key: string; box: string }> => (
  ask(budget, '/api/inbox/key', { on: true, ...had }))

/** Tells the server what was decided and takes what is waiting there. */
async function exchange() {
  const { key, box } = inbox
  const budget = await activeBudget() as Budget | null
  if (!key || !budget?.token || budget.revoked || budget.role !== 'editor') return
  const told = toTell(inbox)
  const reply = await ask(budget, '/api/inbox/exchange', { decided: told })
  // Turned off, or on again, while it was on its way.
  if (inbox.key !== key) return
  if (!reply.on) {
    // A new code, or a server put back as it was before. The shortcut has the
    // key it always had, and gets it back.
    const opened = await openKey(budget, { key, box })
    if (inbox.key === key) {
      change({ ...inbox, ...opened, heard: opened.key === key ? inbox.heard : null })
    }
    return
  }
  const before = inbox
  const next = received(inbox, reply, told, { budget: name, own: getCurrency(), here: isIn })
  const same = next.waiting.length === before.waiting.length
    && next.waiting.every((one, i) => one.id === before.waiting[i].id)
  if (same && next.heard === before.heard && next.decided.length === before.decided.length) return
  keep(next)
  if (same) show()
  else whenStill(show)
}

let asking = false

/** After each sync, which is how it is known that the server is there. */
export function startInbox() {
  syncEvents.addEventListener('state', async (event) => {
    const { state } = (event as CustomEvent).detail
    if (asking || !['synced', 'read_only', 'conflict'].includes(state)) return
    asking = true
    try {
      await inTurn(exchange)
    } catch {
      // Asked again after the next one. A server from before 1.10 always says no.
    } finally {
      asking = false
    }
  })
}

/* --- on and off --------------------------------------------------------------- */

const problem = (error: unknown) => new Error(t(
  error instanceof Answer
    ? [404, 405].includes(error.status) ? 'payments.error.oldServer' : 'payments.error.refused'
    : 'payments.error.unreachable'))

/** What to put in the shortcut, and when it was last there. Null while off. */
export function useShortcut(): { key: string; heard: string | null } | null {
  const { key, heard } = useInbox()
  return useMemo(() => (key ? { key, heard } : null), [key, heard])
}

export async function turnOn(budget: Budget) {
  await inTurn(async () => {
    change({ ...inbox, ...await openKey(budget), heard: null })
  }).catch((error) => { throw problem(error) })
}

/** What is already waiting here stays. */
export async function turnOff(budget: Budget) {
  await inTurn(async () => {
    await ask(budget, '/api/inbox/key', { on: false })
    change({ ...inbox, key: '', box: '', heard: null, decided: [] })
  }).catch((error) => { throw problem(error) })
}

/** For a budget that is being taken off this device: nobody would collect what
    the shortcut goes on sending. Without waiting, as the server may not be there. */
export function abandon(budget: Budget) {
  if (!budget.token || budget.role !== 'editor') return
  ask(budget, '/api/inbox/key', { on: false }, true).catch(() => {})
}
