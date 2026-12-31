import { getMeta, setMeta } from '../core/db.js'
import { fitting, isBlank, VERSION, type Draft } from '../core/draft.js'
import { decimalSeparator } from '../core/i18n.js'
import { nowIso } from '../core/util.js'
import type { Replica } from './types'

/* The new entry being typed. It belongs to the budget that is open and to this
   device: it is never sent, and goes with the budget when that is removed. */

export type { Draft, FormName, Values } from '../core/draft.js'

const KEY = 'draft'

let draft: Draft | null = null
/** Left from before the app was opened: worth a word, or an amount from
    yesterday could pass for one just typed. */
let found = false

/** Read before the first screen is drawn, like everything else. */
export async function loadDraft(replica: Replica) {
  try {
    draft = fitting(await getMeta(KEY) as Draft | null, replica, decimalSeparator)
    found = !!draft
  } catch {
    // Something half typed is no reason for the app not to open.
  }
}

export const currentDraft = () => draft
export const foundSince = () => (found && draft ? draft.since : null)

// One at a time, and always the last: the one before may still be on its way.
let writing = Promise.resolve()
function write() {
  writing = writing.then(() => setMeta(KEY, draft)).catch(() => {
    // No room on the device: the entry is still on the screen, as it always was.
  })
}

export function keepDraft(next: Omit<Draft, 'version' | 'since' | 'separator'>) {
  if (isBlank(next)) return dropDraft()
  draft = { ...next, version: VERSION, since: draft?.since ?? nowIso(), separator: decimalSeparator }
  write()
}

export function dropDraft() {
  if (!draft) return
  draft = null
  found = false
  write()
}
