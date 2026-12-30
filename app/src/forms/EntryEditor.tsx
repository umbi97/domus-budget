import { t } from '../core/i18n.js'
import { refusalText } from '../core/refusal.js'
import { Button, Dialog } from '../components/ui'
import type { Entry } from '../lib/labels'
import { setOperationDeleted } from '../state/portfolio'
import { useCanEdit } from '../state/budget'
import { put } from '../state/replica'
import { toast } from '../state/toast'
import { ContractForm } from './Contract'
import { EntryFacts } from './EntryFacts'
import { InvoiceForm } from './Invoice'
import { OperationForm } from './Operation'
import { RecurrenceSheet } from './Recurrence'
import { TransactionForm } from './Transaction'

const EDITABLE = [
  'transactions', 'invoices', 'contracts', 'investment_transactions', 'recurrences',
] as const
type EditableTable = (typeof EDITABLE)[number]
export type EditableEntry = Extract<Entry, { table: EditableTable }>

/** The others are lines in Settings, or targets in Statistics, corrected there. */
export const isEditable = (entry: Entry): entry is EditableEntry => (
  (EDITABLE as readonly string[]).includes(entry.table))

/** Any entry, opened to be corrected or deleted; or only read in full, where the
    code allows no more. */
export function EntryEditor({ entry, onClose, onSaved }: {
  entry: EditableEntry
  onClose: () => void
  onSaved?: () => void
}) {
  const editable = useCanEdit()
  if (!editable) return <EntryFacts entry={entry} onClose={onClose} />
  if (entry.table === 'recurrences') {
    return <RecurrenceSheet rec={entry.row} onClose={onClose} onSaved={onSaved} />
  }

  const saved = (message: string) => {
    toast(message)
    onSaved?.()
    onClose()
  }
  const setDeleted = async (deleted: 0 | 1) => {
    if (entry.table === 'investment_transactions') await setOperationDeleted(entry.row, deleted)
    // One line for three tables: what is written back is the row itself.
    else await put(entry.table as 'transactions', { ...entry.row, deleted } as never)
  }
  // Without asking first, because it can be taken back.
  const remove = async () => {
    onClose()
    await setDeleted(1)
    onSaved?.()
    const both = entry.table === 'investment_transactions' && entry.row.linked_transaction_id
    toast(t(both ? 'investments.operationAndMovementDeleted' : 'movements.deleted'), 'ok', {
      label: t('common.undo'),
      fn: () => setDeleted(0),
    })
  }

  const aside = <Button variant="danger" icon="trash" onClick={remove}>{t('common.delete')}</Button>
  const { _conflict: refused } = entry.row

  return (
    <Dialog
      title={t(entry.table === 'investment_transactions' ? 'investments.editOperation' : 'movements.editTitle')}
      onClose={onClose}
    >
      {refused ? <p className="notice" role="alert">{refusalText(refused)}</p> : null}
      {entry.table === 'transactions' ? (
        <TransactionForm existing={entry.row} onSaved={saved} aside={aside} />
      ) : entry.table === 'invoices' ? (
        <InvoiceForm existing={entry.row} onSaved={saved} aside={aside} />
      ) : entry.table === 'contracts' ? (
        <ContractForm existing={entry.row} onSaved={saved} aside={aside} />
      ) : (
        <OperationForm existing={entry.row} onSaved={saved} aside={aside} />
      )}
    </Dialog>
  )
}
