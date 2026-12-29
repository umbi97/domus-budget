import { isTracked } from '../core/operations.js'
import { getById } from '../core/db.js'
import { nowIso } from '../core/util.js'
import { put } from './replica'
import type { Asset, Operation, Transaction, Valuation } from './types'

/** One price per asset and day, and the id says so: two devices recording the
    same day apart from each other agree on one, and a second price for a day
    replaces the first. */
export async function setPrice(
  assetId: string,
  date: string,
  microCents: number,
  source: Valuation['source'],
) {
  const id = `${assetId}:${date}`
  const found = await getById('valuations', id) as Valuation | undefined
  await put('valuations', {
    id,
    created_at: found?.created_at ?? nowIso(),
    updated_at: nowIso(),
    deleted: 0,
    asset_id: assetId,
    date,
    unit_price_micro_cents: microCents,
    source,
  })
}

/** An account has no units to run out of: what says it is empty is a value of
    zero. On the closing date, or on that of the last price if it is later,
    because the latest price is the one that counts. */
export async function closeAsset(asset: Asset, on?: { date: string; lastPrice: string | null }) {
  if (on && !isTracked(asset)) {
    const day = on.lastPrice && on.lastPrice > on.date ? on.lastPrice : on.date
    await setPrice(asset.id, day, 0, 'manual')
  }
  await put('assets', { ...asset, closed: 1 })
}

/** Takes back the zero that closing left behind, or an account reopened by
    mistake would be worth nothing until somebody typed its value again. */
export async function reopenAsset(asset: Asset, valuations: Valuation[]) {
  const last = valuations
    .filter((one) => one.asset_id === asset.id)
    .reduce<Valuation | null>((a, one) => (!a || one.date > a.date ? one : a), null)
  if (!isTracked(asset) && last?.unit_price_micro_cents === 0) {
    await put('valuations', { ...last, deleted: 1 })
  }
  await put('assets', { ...asset, closed: 0 })
}

/** The one place an operation and its entry in the ledger travel together: left
    behind, the entry would be money in the balance with nothing to explain it.
    Undoing brings both back. */
export async function setOperationDeleted(operation: Operation, deleted: 0 | 1) {
  if (operation.linked_transaction_id) {
    const entry = await getById('transactions', operation.linked_transaction_id) as Transaction | undefined
    // Gone already, or never reached this device: nothing to do about it.
    if (entry) await put('transactions', { ...entry, deleted })
  }
  await put('investment_transactions', { ...operation, deleted })
}
