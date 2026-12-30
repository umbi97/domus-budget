import { getById } from '../core/db.js'
import { nowIso } from '../core/util.js'
import { put, type Draft } from './replica'
import type { Target } from './types'

/** Writes what `changed` in core/targets.js says to. The id says what a target is
    for, so one set again in the same month replaces itself. */
export async function saveTargets(rows: (Draft<'targets'> & { id: string })[]) {
  const before = await Promise.all(
    rows.map(({ id }) => getById('targets', id) as Promise<Target | undefined>),
  )
  await put('targets', ...rows.map((row, index): Target => ({
    ...row,
    created_at: before[index]?.created_at ?? nowIso(),
    updated_at: nowIso(),
    deleted: 0,
  })))
}
