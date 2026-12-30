import { isTracked } from '../core/operations.js'
import { t } from '../core/i18n.js'
import { kindOf, sizeOf } from '../core/kinds.js'
import { formatDate, formatMoney, formatMonth, formatPercent } from '../core/util.js'
import type {
  Asset, AssetClass, OperationKind, Recurrence, Replica, TableName, Tables, Target,
} from '../state/types'

export const assetClassLabel = (assetClass: AssetClass) => t(`assetClass.${assetClass || 'other'}`)

/** A holding is bought and sold and pays dividends; an account is paid into and
    taken out of and pays interest. Same four kinds, two vocabularies. */
export const kindLabel = (kind: OperationKind, tracked: boolean) => (
  t(tracked ? `invKind.${kind}` : `invKind.${kind}.single`))

export const operationLabel = (kind: OperationKind, asset?: Asset) => (
  kindLabel(kind, !asset || isTracked(asset)))

export const nameIn = (rows: { id: string; name: string }[], id?: string) => (
  rows.find((row) => row.id === id)?.name)

export function recurrenceTitle({ record_type, template }: Recurrence, replica: Replica): string {
  if (record_type === 'transaction') {
    return template.subject || template.description
      || `${template.category} · ${template.subcategory}`
  }
  if (record_type === 'invoice') {
    return template.subject
      ? t('recurrence.invoiceTitled', { subject: template.subject })
      : t('recurrence.invoiceOf', { name: nameIn(replica.users, template.user_id) ?? '?' })
  }
  return template.contractor || t('recordType.contract')
}

/** What it records each time: an expense, an income and a refund are three
    different things to be told is coming. */
export const recurrenceType = ({ record_type, template }: Recurrence): string => (
  t(record_type === 'transaction' ? `add.${kindOf(template)}` : `recordType.${record_type}`))

export type Entry = { [T in TableName]: { table: T; row: Tables[T] } }[TableName]

const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

const targetName = ({ category_id }: Target, { categories }: Replica) => (
  category_id
    ? categories.find((one) => one.id === category_id)?.name ?? '?'
    : t('targets.everything'))

/** Which entry this is, in one line, wherever it has to be named out of place. */
export function describe({ table, row }: Entry, replica: Replica): string {
  switch (table) {
    case 'transactions':
      return joined(row.subject || row.subcategory, kindOf(row) === 'refund' ? t('add.refund') : undefined,
        formatMoney(sizeOf(row)), formatDate(row.date))
    case 'invoices':
      return joined(t('movements.invoiceTitle', { number: row.number, year: row.year }),
        row.subject, formatMoney(row.amount_cents))
    case 'contracts':
      return joined(row.contractor || t('recordType.contract'),
        formatMoney(row.amount_cents), formatDate(row.payment_date))
    case 'investment_transactions':
      return joined(nameIn(replica.assets, row.asset_id) ?? t('recordType.investment'),
        formatMoney(row.amount_cents), formatDate(row.date))
    case 'valuations':
      return joined(t('valuation.title', { name: nameIn(replica.assets, row.asset_id) ?? '?' }),
        formatDate(row.date))
    case 'targets':
      return joined(t('targets.one'), targetName(row, replica), nameIn(replica.users, row.user_id),
        row.amount_cents ? formatMoney(row.amount_cents) : t('targets.noTarget'), formatMonth(row.month))
    case 'recurrences':
      return joined(t('recurrence.sheetTitle'), recurrenceTitle(row, replica))
    default:
      return row.name
  }
}

/** With its sign written out, for a figure that can go either way. */
export const signed = (cents: number) => (
  cents > 0 ? `+${formatMoney(cents)}` : cents < 0 ? `−${formatMoney(-cents)}` : formatMoney(0))

/** A movement: the sign says which way, so that no colour has to. */
export const signedPercent = (ratio: number) => {
  // As it will be written, to a tenth: what reads as 0% has no direction.
  const tenths = Math.round(ratio * 1000)
  return `${tenths > 0 ? '+' : tenths < 0 ? '−' : ''}${formatPercent(Math.abs(ratio))}`
}
