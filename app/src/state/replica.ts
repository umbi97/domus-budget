import { useSyncExternalStore } from 'react'
import { filed } from '../core/categories.js'
import { deviceId, putLocal, rowMeta } from '../core/db.js'
import { createStore, readReplica } from '../core/replica.js'
import { requestSync } from '../core/sync.js'
import type { Replica, Row, TableName, Tables } from './types'

const store = createStore(readReplica)

export const refresh: () => Promise<void> = store.refresh

/** The same, for what is not a component. */
export const held = () => store.current() as unknown as Replica

/** Everything the device holds of the active budget. Loaded before the first
    screen is drawn, so no screen has to think about it not being there. */
export function useReplica(): Replica {
  return useSyncExternalStore(store.subscribe, store.current) as Replica
}

/** What a form writes: the row without the fields that are nobody's to fill. */
export type Draft<T extends TableName> = Omit<Tables[T], keyof Row>

/** Saves a new record, or an edit of `existing`, and shows it. Sending it is
    left to the sync, whether the server is there or not. A new one that comes
    from something known has its `id` from there: it cannot be recorded twice. */
export async function save<T extends TableName>(
  table: T,
  values: Draft<T>,
  existing?: Tables[T] | null,
  id?: string,
): Promise<Tables[T]> {
  const stored = await write(table, {
    ...filed(table, values, existing, (store.current() as unknown as Replica).categories),
    ...rowMeta(existing ?? null),
    ...(id ? { id } : {}),
    device_id: await deviceId(),
  } as unknown as Tables[T])
  await refresh()
  return stored
}

/** Writes rows as they are, all of them before anything is redrawn. */
export async function put<T extends TableName>(table: T, ...rows: Tables[T][]) {
  for (const row of rows) await write(table, { ...row, device_id: await deviceId() })
  await refresh()
}

async function write<T extends TableName>(table: T, row: Tables[T]): Promise<Tables[T]> {
  const stored = await putLocal(table, row)
  requestSync()
  return stored
}
