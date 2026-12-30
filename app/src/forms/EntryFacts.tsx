import { t } from '../core/i18n.js'
import { kindOf, sizeOf } from '../core/kinds.js'
import { formatQuantity } from '../core/units.js'
import { formatDateLong, formatMoney } from '../core/util.js'
import { Dialog } from '../components/ui'
import { operationLabel, type Entry } from '../lib/labels'
import { useReplica } from '../state/replica'
import type { Replica } from '../state/types'

type Fact = [label: string, value: string | null | undefined]

function factsOf(entry: Entry, { users, assets }: Replica): Fact[] {
  const name = (id: string) => users.find((user) => user.id === id)?.name ?? '?'
  switch (entry.table) {
    case 'transactions': {
      const { row } = entry
      return [
        [t(`add.${kindOf(row)}`), formatMoney(sizeOf(row))],
        [t('add.date'), formatDateLong(row.date)],
        [t('add.subject'), row.subject],
        [t('add.description'), row.description],
        [t('add.category'), row.category],
        [t('add.subcategory'), row.subcategory],
        [t('add.person'), row.shares.length > 1
          ? row.shares.map((share) => `${name(share.user_id)} ${formatMoney(Math.abs(share.share_cents))}`).join(', ')
          : row.shares.map((share) => name(share.user_id)).join()],
      ]
    }
    case 'invoices': {
      const { row } = entry
      return [
        [t('add.amount'), formatMoney(row.amount_cents)],
        [t('add.invoice.number'), `${row.number}/${row.year}`],
        [t('add.person'), name(row.user_id)],
        [t('add.invoice.recipient'), row.subject],
        [t('add.invoice.issueDate'), formatDateLong(row.issue_date)],
        [t('add.invoice.payment'), row.payment_date ? formatDateLong(row.payment_date) : t('add.invoice.unpaid')],
        [t('add.invoice.type'), t(`movements.invoiceType.${row.invoice_type}`)],
        [t('common.notes'), row.notes],
      ]
    }
    case 'contracts': {
      const { row } = entry
      return [
        [t('add.amount'), formatMoney(row.amount_cents)],
        [t('add.person'), name(row.user_id)],
        [t('add.contract.contractor'), row.contractor],
        [t('add.contract.paymentDate'), formatDateLong(row.payment_date)],
        [t('common.notes'), row.notes],
      ]
    }
    case 'investment_transactions': {
      const { row } = entry
      const asset = assets.find((one) => one.id === row.asset_id)
      return [
        [t('invTx.asset'), asset?.name],
        [t('invTx.kind'), operationLabel(row.kind, asset)],
        [t('invTx.amount'), formatMoney(row.amount_cents)],
        [t('invTx.quantity'), row.quantity_micro ? formatQuantity(row.quantity_micro) : null],
        [t('invTx.fees'), row.fees_cents ? formatMoney(row.fees_cents) : null],
        [t('invTx.date'), formatDateLong(row.date)],
        [t('common.notes'), row.notes],
      ]
    }
    default: return []
  }
}

/** For a device that may only read: everything there is about an entry, a list
    having room for only some of it. */
export function EntryFacts({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const replica = useReplica()
  return (
    <Dialog title={t('movements.entry')} onClose={onClose}>
      <dl className="facts">
        {factsOf(entry, replica).filter(([, value]) => value).map(([label, value]) => (
          <div key={label}>
            <dt className="legend">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}
