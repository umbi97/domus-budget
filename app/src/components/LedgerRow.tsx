import { t } from '../core/i18n.js'
import { kindOf, sizeOf } from '../core/kinds.js'
import { dayOf } from '../core/ledger.js'
import { formatDate, formatMoney } from '../core/util.js'
import type { Contract, Invoice, LedgerType, Transaction } from '../state/types'
import { useReplica } from '../state/replica'
import { RowLine } from './RowLine'
import { Glyph, MemberStack, RowStatus, Stamp } from './ui'

export type LedgerEntry =
  | { type: 'transaction'; row: Transaction }
  | { type: 'invoice'; row: Invoice }
  | { type: 'contract'; row: Contract }

export const TABLE = {
  transaction: 'transactions', invoice: 'invoices', contract: 'contracts',
} as const satisfies Record<LedgerType, string>

/** Written by a repetition: its id is the repetition's own, and the day. */
const isRepeated = (id: string) => id.includes(':')

export function LedgerRow({ entry, dated, onOpen }: {
  entry: LedgerEntry
  /** Says the day, where no heading does. */
  dated?: boolean
  onOpen?: () => void
}) {
  const { categories } = useReplica()
  const { row } = entry
  const day = dated ? formatDate(dayOf(entry.type, row)) : null
  const marks = (
    <>
      <RowStatus row={row} />
      {isRepeated(row.id) ? <Stamp icon="repeat">{t('movements.recurring')}</Stamp> : null}
    </>
  )

  if (entry.type === 'transaction') {
    const { subject, description, category, subcategory, shares } = entry.row
    const kind = kindOf(entry.row)
    const income = kind === 'income'
    return (
      <RowLine
        glyph={<Glyph icon={categories.find((one) => one.name === category)?.icon} income={income} />}
        title={subject || subcategory}
        marks={(
          <>
            {kind === 'refund' ? <Stamp icon="refund">{t('add.refund')}</Stamp> : null}
            {marks}
          </>
        )}
        sub={(
          <>
            <MemberStack ids={shares.map((share) => share.user_id)} />
            <span className="row__text">
              {[day, description, category, subcategory].filter(Boolean).join(' · ')}
            </span>
          </>
        )}
        right={<Amount cents={sizeOf(row)} income={income} back={kind === 'refund'} />}
        onOpen={onOpen}
      />
    )
  }
  if (entry.type === 'invoice') {
    const { number, year, subject, user_id, issue_date, payment_date, invoice_type, notes } = entry.row
    return (
      <RowLine
        glyph={<Glyph name="receipt" income={!!payment_date} />}
        title={t(subject ? 'movements.invoiceTitled' : 'movements.invoiceTitle', { number, year, subject })}
        marks={(
          <>
            {payment_date ? null : <Stamp tone="red">{t('movements.unpaid')}</Stamp>}
            {marks}
          </>
        )}
        sub={(
          <>
            <MemberStack ids={[user_id]} />
            <span className="row__text">
              {[
                t('movements.issuedOn', { date: formatDate(issue_date) }),
                payment_date ? t('movements.paidOn', { date: formatDate(payment_date) }) : null,
                t(`movements.invoiceType.${invoice_type}`),
                notes,
              ].filter(Boolean).join(' · ')}
            </span>
          </>
        )}
        right={<Amount cents={row.amount_cents} income plain={!payment_date} />}
        onOpen={onOpen}
      />
    )
  }
  const { contractor, user_id, notes } = entry.row
  return (
    <RowLine
      glyph={<Glyph name="contract" income />}
      title={contractor || t('recordType.contract')}
      marks={marks}
      sub={(
        <>
          <MemberStack ids={[user_id]} />
          <span className="row__text">{[day, notes].filter(Boolean).join(' · ')}</span>
        </>
      )}
      right={<Amount cents={row.amount_cents} income />}
      onOpen={onOpen}
    />
  )
}

/** The sign says which way it went; the colour, what counts as income. A refund
    came in and is not income. An invoice nobody has paid yet has not gone either
    way. */
export function Amount({ cents, income, plain, back }: {
  cents: number
  income: boolean
  plain?: boolean
  back?: boolean
}) {
  return (
    <span className="amount" data-income={(income && !plain) || undefined}>
      {plain ? '' : income || back ? '+' : '−'}{formatMoney(cents)}
    </span>
  )
}
