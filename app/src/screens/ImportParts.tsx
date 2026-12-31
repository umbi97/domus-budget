import { useRef, useState, type ReactNode } from 'react'
import { t } from '../core/i18n.js'
import { MAX_ROWS, openFile, type Item, type Layout, type Table } from '../core/statement.js'
import { Unreadable } from '../core/unreadable.js'
import { formatDate, formatMoney } from '../core/util.js'
import { Icon } from '../components/Icon'
import { RowLine } from '../components/RowLine'
import { Button } from '../components/ui'
import { useForm } from '../forms/useForm'
import { signed } from '../lib/labels'
import type { Reading } from '../state/imports'

/** A file being imported, and how far it has got. */
export interface Work {
  file: string
  table: Table
  layout: Layout
  /** Null until somebody has looked at the columns. */
  reading: Reading | null
  /** What was said about single movements, where it is not what is proposed. */
  ticks: Map<string, boolean>
  people: string[]
  /** Something was done in it that would have to be done again. */
  worked?: boolean
}

export type OnRead = (file: string, table: Table) => Promise<void>

const KINDS = '.csv,.tsv,.txt,.xlsx,.xls,text/*,application/vnd.ms-excel,'
  + 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function FilePicker({ label, primary, onRead }: {
  label: string
  primary?: boolean
  onRead: OnRead
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const { saving, once } = useForm()
  const open = (file: File) => once(async () => {
    setError('')
    try {
      await onRead(file.name, await openFile(new Uint8Array(await file.arrayBuffer())))
    } catch (problem) {
      if (!(problem instanceof Unreadable)) throw problem
      setError(t(`import.unreadable.${problem.reason}`, { count: MAX_ROWS }))
    }
  })
  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={KINDS}
        hidden
        onChange={(event) => {
          const [file] = event.target.files ?? []
          // The same file again, after it was corrected, is another choice.
          event.target.value = ''
          if (file) open(file)
        }}
      />
      {primary ? (
        <Button variant="primary" icon="receipt" loading={saving} onClick={() => input.current?.click()}>
          {label}
        </Button>
      ) : <button type="button" className="link" onClick={() => input.current?.click()}>{label}</button>}
      <p className="field-error" role="alert" hidden={!error}>
        {error ? <Icon name="alert" size={14} /> : null}
        {error}
      </p>
    </div>
  )
}

export function MovementLine({ item }: { item: Item }) {
  return (
    <div className="import-line">
      <RowLine
        title={item.name || t('import.noName')}
        sub={<span className="row__text">{[formatDate(item.day), item.details].filter(Boolean).join(' · ')}</span>}
        right={<span className="amount" data-income={item.cents > 0 || undefined}>{signed(item.cents)}</span>}
      />
    </div>
  )
}

export function FileLine({ file, onRead, children }: {
  file: string
  onRead: OnRead
  children?: ReactNode
}) {
  return (
    <div className="import-file">
      <span className="import-file__name code">{file}</span>
      {children}
      <FilePicker label={t('import.another')} onRead={onRead} />
    </div>
  )
}

/** What the movements come to, each way. */
export function flowsOf(items: Item[]): string {
  const sum = (way: number) => Math.abs(items.filter((item) => Math.sign(item.cents) === way)
    .reduce((total, item) => total + item.cents, 0))
  const [out, income] = [sum(-1), sum(1)]
  return [
    out && t('import.out', { amount: formatMoney(out) }),
    income && t('import.in', { amount: formatMoney(income) }),
  ].filter(Boolean).join(', ')
}
