import { filed, placer } from '../core/categories.js'
import {
  activeBudget, addRows, deleteRows, deviceId, getAll, getMeta, rowMeta, setMeta,
} from '../core/db.js'
import {
  entriesOf, gather, identify, isImported, recall, type Group, type Movement,
} from '../core/importing.js'
import { readItems, type Layout, type Table } from '../core/statement.js'
import { requestSync } from '../core/sync.js'
import { refresh } from './replica'
import type { Budget, Replica, Transaction } from './types'

/* Reading a file is in core/statement.js, and deciding about what is in it in
   core/importing.js. Here is what needs the budget: what is remembered from one
   file to the next, and writing the entries. */

/** What a file brought, so that it can be taken back as a whole. */
export interface Import {
  file: string
  /** yyyy-mm-dd */
  day: string
  ids: string[]
  undone?: boolean
}

const LAYOUTS = 'import_layouts'
const LAST = 'last_import'
/** More kinds of file than anybody has banks. */
const MOST_LAYOUTS = 30

/** How a file made like this one was read the last time, on this device. */
export async function knownLayout({ signature }: Table): Promise<Layout | null> {
  return (await getMeta(LAYOUTS, {}))[signature] ?? null
}

async function rememberLayout({ signature }: Table, layout: Layout) {
  const { [signature]: _, ...others } = await getMeta(LAYOUTS, {})
  const kept = Object.entries(others).slice(1 - MOST_LAYOUTS)
  await setMeta(LAYOUTS, Object.fromEntries([...kept, [signature, layout]]))
}

export const lastImport = (): Promise<Import | null> => getMeta(LAST)

/** The movements of a file, ready to be looked at. */
export interface Reading {
  items: Movement[]
  groups: Group[]
  /** The ids of entries from a file that somebody deleted since. */
  gone: Set<string>
}

export async function read(table: Table, layout: Layout, replica: Replica): Promise<Reading> {
  const { remote_uid, key } = await activeBudget() as Budget
  const items = identify(readItems(table, layout), remote_uid ?? key) as Movement[]
  const gone = new Set((await getAll('transactions') as Transaction[])
    .filter((row) => row.deleted && isImported(row.id)).map((row) => row.id))
  // Those were not deleted one by one: the whole file was taken back, and here it
  // is again.
  const last = await lastImport()
  if (last?.undone) last.ids.forEach((id) => gone.delete(id))
  return {
    items,
    gone,
    groups: gather(items.filter((item) => !item.problem), recall(replica.transactions),
      (memory) => placeNow(memory, replica)),
  }
}

interface Place {
  category_id?: string
  category: string
  subcategory_id?: string
  subcategory: string
}

/** Where something is filed, by the categories as they are now: one may have been
    renamed since. Null when there is no such place any more. */
export function placeNow(place: Place, { categories }: Replica): Place | null {
  const { category_id, category, subcategory_id, subcategory } = placer(categories)(place) as Place
  const row = categories.find((one) => one.name === category)
  return row?.subcategories.includes(subcategory)
    ? { category_id, category, subcategory_id, subcategory } : null
}

/** Writes the entries, all of them or none. */
export async function add(
  groups: Group[],
  chosen: (item: Movement) => boolean,
  everyone: string[],
  { categories }: Replica,
  from: { file: string; day: string; table: Table; layout: Layout },
): Promise<Import> {
  const device_id = await deviceId()
  const rows = entriesOf(groups, chosen, everyone).map((row) => ({
    ...filed('transactions', row, null, categories), ...rowMeta(null), id: row.id, device_id,
  }))
  const ids = await addRows('transactions', rows) as string[]
  const done = { file: from.file, day: from.day, ids }
  if (ids.length) await setMeta(LAST, done)
  await rememberLayout(from.table, from.layout)
  requestSync()
  await refresh()
  return done
}

/** Deletes what a file brought. Returns how many there still were. */
export async function takeBack(done: Import): Promise<number> {
  const count = await deleteRows('transactions', done.ids, await deviceId())
  await setMeta(LAST, { ...done, undone: true })
  requestSync()
  await refresh()
  return count
}
