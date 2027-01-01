import { useEffect, useMemo, useRef, useState } from 'react'
import { ledgerCsv, ledgerXlsx } from '../core/export.js'
import { currencySymbol, t } from '../core/i18n.js'
import { byDay, passes, sorted, totalsOf } from '../core/ledger.js'
import { addDays, formatDate, formatDateLong, formatMoney, todayIso } from '../core/util.js'
import { Icon } from '../components/Icon'
import { LedgerRow, TABLE, type LedgerEntry } from '../components/LedgerRow'
import {
  Button, Chip, Dialog, EmptyState, Field, IconButton, Input, ReadOnlyNote, Segmented, Select,
} from '../components/ui'
import { EntryEditor, type EditableEntry } from '../forms/EntryEditor'
import { download } from '../lib/download'
import { signed } from '../lib/labels'
import { useCanEdit } from '../state/budget'
import { useReplica } from '../state/replica'
import { go } from '../state/route'
import { toast } from '../state/toast'
import type { Kind, LedgerType, Replica } from '../state/types'
import { ImportScreen } from './Import'

const TYPES: { value: LedgerType; label: string }[] = [
  { value: 'transaction', label: 'movements.tab.transactions' },
  { value: 'invoice', label: 'movements.tab.invoices' },
  { value: 'contract', label: 'movements.tab.contracts' },
]
const SORTS = {
  'date-desc': 'movements.sort.dateDesc',
  'date-asc': 'movements.sort.dateAsc',
  'amount-desc': 'movements.sort.amountDesc',
  'amount-asc': 'movements.sort.amountAsc',
}
type Sort = keyof typeof SORTS

const KEYS = [
  'from', 'to', 'direction', 'invoice_type', 'category', 'subcategory', 'person',
  'paid', 'year', 'number', 'who', 'text', 'min', 'max',
] as const
type Key = (typeof KEYS)[number]
type Filters = Partial<Record<Key | 'query', string>>

/* What somebody was looking at is still there when they come back to it, for as
   long as the app is open. */
const kept: {
  type: LedgerType
  filters: Record<LedgerType, Filters>
  sort: Record<LedgerType, Sort>
  importing: boolean
} = {
  importing: false,
  type: 'transaction',
  filters: { transaction: {}, invoice: {}, contract: {} },
  sort: { transaction: 'date-desc', invoice: 'date-desc', contract: 'date-desc' },
}

/** From a figure somewhere else, to the entries behind it. */
export function openLedger(type: LedgerType, filters: Filters) {
  kept.type = type
  kept.filters = { ...kept.filters, [type]: filters }
  kept.importing = false
  go('movements')
}

const PAGE = 100

const FILES = {
  xlsx: { write: ledgerXlsx, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  csv: { write: ledgerCsv, mime: 'text/csv' },
}

/** The entries, or in their place a file being added to them. */
export function LedgerScreen() {
  const [importing, setImporting] = useState(kept.importing)
  useEffect(() => { kept.importing = importing })
  return importing
    ? <ImportScreen onClose={() => setImporting(false)} />
    : <Entries onImport={() => setImporting(true)} />
}

function Entries({ onImport }: { onImport: () => void }) {
  const replica = useReplica()
  const editable = useCanEdit()
  const [type, setType] = useState(kept.type)
  const [allFilters, setAllFilters] = useState(kept.filters)
  const [allSorts, setAllSorts] = useState(kept.sort)
  const [filtering, setFiltering] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [editing, setEditing] = useState<LedgerEntry | null>(null)
  const [room, setRoom] = useState(PAGE)
  useEffect(() => { Object.assign(kept, { type, filters: allFilters, sort: allSorts }) })

  const filters = allFilters[type]
  const sort = allSorts[type]
  const change = (next: Filters) => {
    setAllFilters({ ...allFilters, [type]: next })
    setRoom(PAGE)
  }

  const rows = useMemo(() => sorted(
    type,
    (replica[TABLE[type]] as LedgerEntry['row'][]).filter((row) => passes(type, row, filters)),
    sort,
  ) as LedgerEntry['row'][], [replica, type, filters, sort])
  const totals = useMemo(() => totalsOf(type, rows), [type, rows])

  const more = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!more.current) return
    const observer = new IntersectionObserver((seen) => {
      if (seen.some((one) => one.isIntersecting)) setRoom((current) => current + PAGE)
    }, { rootMargin: '600px 0px' })
    observer.observe(more.current)
    return () => observer.disconnect()
  }, [room, rows])

  const chips = KEYS.filter((key) => filters[key]).map((key) => ({ key, label: chipLabel(key, filters[key]!, replica) }))
  const without = (key: Key) => {
    const next = { ...filters }
    delete next[key]
    if (key === 'category') delete next.subcategory
    change(next)
  }
  const narrowed = chips.length > 0 || !!filters.query

  const shown = rows.slice(0, room)
  // By amount there are no days to group by: one list, each with its own date.
  const groups = sort.startsWith('date')
    ? byDay(type, shown) as { day: string; rows: LedgerEntry['row'][] }[]
    : [{ day: '', rows: shown }]

  const exportButton = useRef<HTMLButtonElement>(null)
  const save = async (as: keyof typeof FILES) => {
    const file = `${t(`export.file.${type}`)}-${todayIso()}.${as}`
    const { write, mime } = FILES[as]
    if (!await download(file, await write(type, rows, replica.users), mime)) return
    exportButton.current?.focus()
    setExporting(false)
    toast(t('export.ready', { count: rows.length, file }))
  }
  const importButton = editable && type === 'transaction'
    ? <Button size="sm" icon="receipt" onClick={onImport}>{t('import.button')}</Button> : null

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__title">
          <h1 className="page-title">{t('nav.movements')}</h1>
          <div className="acts">
            {importButton}
            <Button
              size="sm"
              icon="download"
              ref={exportButton}
              aria-expanded={exporting}
              disabled={!rows.length && !exporting}
              onClick={() => setExporting(!exporting)}
            >
              {t('export.button')}
            </Button>
          </div>
        </div>
        <Segmented
          label={t('movements.typeLabel')}
          options={TYPES.map(({ value, label }) => ({ value, label: t(label) }))}
          value={type}
          onChange={(next) => {
            setType(next)
            setRoom(PAGE)
          }}
        />
      </div>

      {exporting ? (
        <div className="sheet export">
          <p>{t('export.what', { count: rows.length })}</p>
          <div className="acts">
            <Button size="sm" disabled={!rows.length} onClick={() => save('xlsx')}>{t('export.xlsx')}</Button>
            <Button size="sm" disabled={!rows.length} onClick={() => save('csv')}>{t('export.csv')}</Button>
          </div>
        </div>
      ) : null}

      {editable ? null : <ReadOnlyNote />}

      <div className="filter-bar">
        <div className="search">
          <span className="search__icon"><Icon name="search" size={16} /></span>
          <Input
            type="search"
            aria-label={t('movements.search')}
            placeholder={t('movements.search')}
            value={filters.query ?? ''}
            onChange={(event) => change({ ...filters, query: event.target.value })}
          />
          {filters.query ? (
            <span className="search__clear">
              <IconButton
                icon="close"
                size={15}
                label={t('movements.searchClear')}
                onClick={() => change({ ...filters, query: '' })}
              />
            </span>
          ) : null}
        </div>
        <Button
          icon="filter"
          aria-label={chips.length ? t('movements.filtersActive', { count: chips.length }) : undefined}
          onClick={() => setFiltering(true)}
        >
          {t('movements.filters')}
          {chips.length ? <span className="count code">{chips.length}</span> : null}
        </Button>
        <Select
          className="sort"
          aria-label={t('movements.sortLabel')}
          value={sort}
          onChange={(event) => {
            setAllSorts({ ...allSorts, [type]: event.target.value as Sort })
            setRoom(PAGE)
          }}
        >
          {(Object.keys(SORTS) as Sort[]).map((one) => <option key={one} value={one}>{t(SORTS[one])}</option>)}
        </Select>
      </div>

      {chips.length ? (
        <div className="chips">
          {chips.map(({ key, label }) => (
            <Chip key={key} removeLabel={t('movements.removeFilter', { label })} onRemove={() => without(key)}>
              {label}
            </Chip>
          ))}
          <button type="button" className="link" onClick={() => change({ query: filters.query })}>
            {t('movements.clearFilters')}
          </button>
        </div>
      ) : null}

      <div className="total-strip" role="status">
        <Total label={t(narrowed ? 'movements.matching' : 'movements.all')} value={String(totals.count)} />
        {type === 'transaction' ? (
          <>
            <Total label={t('stats.income')} value={formatMoney(totals.income)} income={totals.income > 0} />
            <Total label={t('stats.expenses')} value={formatMoney(totals.expense)} />
            <Total label={t('stats.balance')} value={signed(totals.balance)} income={totals.balance > 0} />
          </>
        ) : (
          <>
            {type === 'invoice' ? (
              <Total label={t('movements.unpaid')} value={formatMoney(totals.unpaid)} due={totals.unpaid > 0} />
            ) : null}
            <Total label={t('movements.total')} value={formatMoney(totals.income)} income={totals.income > 0} />
          </>
        )}
      </div>

      {rows.length ? (
        <div className="sheet">
          {groups.map(({ day, rows: ofDay }) => (
            <section key={day}>
              {day ? (
                <header className="day-head">
                  <h2>{dayName(day)}</h2>
                  <span className="code">{signed(totalsOf(type, ofDay).balance)}</span>
                </header>
              ) : null}
              <ul>
                {ofDay.map((row) => {
                  const entry = { type, row } as LedgerEntry
                  return (
                    <li key={row.id}>
                      <LedgerRow entry={entry} dated={!day} onOpen={() => setEditing(entry)} />
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {rows.length > room ? (
            <div ref={more} className="more-mark">
              <button type="button" className="link" onClick={() => setRoom(room + PAGE)}>
                {t('movements.showMore')} · {t('movements.shownOf', { shown: room, total: rows.length })}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="sheet">
          <EmptyState
            title={t(narrowed ? 'movements.noneMatching' : 'movements.noneAtAll')}
            says={t(narrowed ? 'movements.noneMatching.says' : 'movements.noneAtAll.says')}
            action={narrowed
              ? <Button onClick={() => change({})}>{t('movements.clearFilters')}</Button>
              : undefined}
          />
        </div>
      )}

      {filtering ? (
        <FilterSheet
          type={type}
          filters={filters}
          onClose={() => setFiltering(false)}
          onApply={(next) => {
            change({ ...next, query: filters.query })
            setFiltering(false)
          }}
        />
      ) : null}
      {editing ? (
        <EntryEditor
          entry={{ table: TABLE[editing.type], row: editing.row } as EditableEntry}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function dayName(day: string) {
  const today = todayIso()
  const near = day === today ? t('common.today') : day === addDays(today, -1) ? t('common.yesterday') : null
  return near ? `${near} · ${formatDateLong(day)}` : formatDateLong(day)
}

function Total({ label, value, income, due }: {
  label: string
  value: string
  income?: boolean
  due?: boolean
}) {
  return (
    <div className="total-cell">
      <span className="legend">{label}</span>
      <span className="total-cell__value" data-income={income || undefined} data-due={due || undefined}>
        {value}
      </span>
    </div>
  )
}

/* --- filters -------------------------------------------------------------- */

const DIRECTIONS: Record<Kind, string> = {
  income: 'stats.income', expense: 'stats.expenses', refund: 'movements.filter.refunds',
}

function chipLabel(key: Key, value: string, { users }: Replica): string {
  switch (key) {
    case 'from': return t('movements.chip.from', { date: formatDate(value) })
    case 'to': return t('movements.chip.to', { date: formatDate(value) })
    case 'direction': return t(DIRECTIONS[value as Kind])
    case 'invoice_type': return t(`movements.invoiceType.${value}`)
    case 'person': return users.find((user) => user.id === value)?.name ?? '?'
    case 'paid': return t(value === 'paid' ? 'movements.filter.paid' : 'movements.filter.unpaid')
    case 'year': return t('movements.chip.year', { value })
    case 'number': return t('movements.chip.number', { value })
    case 'who': return t('movements.chip.subject', { value })
    case 'min': return `${t('movements.chip.min', { value })} ${currencySymbol}`
    case 'max': return `${t('movements.chip.max', { value })} ${currencySymbol}`
    case 'text': return `“${value}”`
    default: return value
  }
}

function FilterSheet({ type, filters, onApply, onClose }: {
  type: LedgerType
  filters: Filters
  onApply: (filters: Filters) => void
  onClose: () => void
}) {
  const { categories, users } = useReplica()
  const [draft, setDraft] = useState(filters)
  const set = (patch: Filters) => setDraft({ ...draft, ...patch })
  const subcategories = categories.find((one) => one.name === draft.category)?.subcategories ?? []

  const select = (key: Key, label: string, options: [string, string][]) => (
    <Field label={label}>
      {(control) => (
        <Select
          {...control}
          value={draft[key] ?? ''}
          onChange={(event) => set({
            [key]: event.target.value, ...(key === 'category' ? { subcategory: '' } : {}),
          })}
        >
          <option value="">{t('movements.filter.all')}</option>
          {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </Select>
      )}
    </Field>
  )
  const text = (key: Key, label: string) => (
    <Field label={label}>
      {(control) => (
        <Input {...control} value={draft[key] ?? ''} onChange={(event) => set({ [key]: event.target.value })} />
      )}
    </Field>
  )
  const pair = (label: string, [one, other]: [Key, string][], type_: 'date' | 'text') => (
    <Field label={label}>
      <div className={type_ === 'date' ? 'pair pair--dates' : 'pair'}>
        {[one, other].map(([key, name]) => (
          <Input
            key={key}
            type={type_}
            aria-label={name}
            placeholder={name}
            inputMode={type_ === 'text' ? 'decimal' : undefined}
            value={draft[key] ?? ''}
            onChange={(event) => set({ [key]: event.target.value })}
          />
        ))}
      </div>
    </Field>
  )

  return (
    <Dialog
      title={t('movements.filters')}
      onClose={onClose}
      footer={(
        <>
          <Button onClick={() => onApply({})}>{t('movements.filter.reset')}</Button>
          <Button variant="primary" onClick={() => onApply(draft)}>{t('movements.filter.apply')}</Button>
        </>
      )}
    >
      <div className="form">
        {pair(t('movements.filter.period'), [['from', t('stats.period.from')], ['to', t('stats.period.to')]], 'date')}
        {type === 'transaction' ? (
          <>
            {select('direction', t('movements.filter.kind'), [
              ['income', t(DIRECTIONS.income)], ['expense', t(DIRECTIONS.expense)], ['refund', t(DIRECTIONS.refund)],
            ])}
            {select('category', t('movements.filter.category'), categories.map((one) => [one.name, one.name]))}
            {subcategories.length
              ? select('subcategory', t('movements.filter.subcategory'), subcategories.map((one) => [one, one]))
              : null}
          </>
        ) : null}
        {type === 'invoice' ? (
          <>
            {select('paid', t('movements.filter.paidState'), [
              ['paid', t('movements.filter.paid')], ['unpaid', t('movements.filter.unpaid')],
            ])}
            {pair(t('movements.filter.yearNumber'), [
              ['year', t('movements.filter.year')], ['number', t('movements.filter.number')],
            ], 'text')}
            {select('invoice_type', t('movements.filter.kind'), [
              ['electronic', t('movements.invoiceType.electronic')], ['manual', t('movements.invoiceType.manual')],
            ])}
          </>
        ) : null}
        {select('person', t('movements.filter.person'), users.map((user) => [user.id, user.name]))}
        {text('who', t(type === 'contract' ? 'movements.filter.contractor' : 'movements.filter.subject'))}
        {text('text', t(type === 'transaction' ? 'movements.filter.inDescription' : 'movements.filter.inNotes'))}
        {pair(`${t('movements.filter.amountRange')} ${currencySymbol}`, [
          ['min', t('movements.filter.min')], ['max', t('movements.filter.max')],
        ], 'text')}
      </div>
    </Dialog>
  )
}
