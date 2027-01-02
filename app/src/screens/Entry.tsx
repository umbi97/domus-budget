import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseAmount, pressKey } from '../core/formula.js'
import { currencySymbol, decimalSeparator, getCurrency, getLocale, t } from '../core/i18n.js'
import { sizeOf } from '../core/kinds.js'
import { frequencyLabel, lastOccurrence } from '../core/recurring.js'
import { expiringRecurrences, snoozeRenewal } from '../core/renewals.js'
import { hold } from '../core/unsaved.js'
import { formatDate, formatMoney } from '../core/util.js'
import { Icon, type IconName } from '../components/Icon'
import { LedgerRow, TABLE, type LedgerEntry } from '../components/LedgerRow'
import { Button, Glyph, Panel, ReadOnlyNote, Segmented } from '../components/ui'
import { ContractForm } from '../forms/Contract'
import { EntryEditor, type EditableEntry } from '../forms/EntryEditor'
import { amountNote } from '../forms/fields'
import { InvoiceForm } from '../forms/Invoice'
import { OperationForm } from '../forms/Operation'
import { RecurrenceSheet } from '../forms/Recurrence'
import { TransactionForm } from '../forms/Transaction'
import { recurrenceTitle } from '../lib/labels'
import { when } from '../lib/when'
import { useCanEdit } from '../state/budget'
import { useConnection } from '../state/connection'
import {
  currentDraft, dropDraft, foundSince, keepDraft, type FormName, type Values,
} from '../state/draft'
import { useReplica } from '../state/replica'
import { go, type Route } from '../state/route'
import { toast } from '../state/toast'
import type { Recurrence, Replica } from '../state/types'
import { Around, type Changed } from '../state/unsaved'
import { NewPayment, useKeptPayments, WaitingPayments } from './Payments'

export function EntryScreen() {
  const editable = useCanEdit()
  const { users } = useReplica()
  const working = editable && users.length > 0
  const kept = useKeptPayments()
  return (
    <div className="entry-layout">
      <h1 className="sr-only">{t('nav.add')}</h1>
      {working ? <NewPayment /> : null}
      {working ? kept.input : null}
      {working ? kept.above : null}
      {!editable ? <ReadOnly /> : users.length ? <Composer /> : <NobodyYet />}
      <div className="stubs">
        {working ? <WaitingPayments /> : null}
        {editable ? <Renewals /> : null}
        <Today />
        {working ? kept.below : null}
      </div>
    </div>
  )
}

/* --- the slip ------------------------------------------------------------- */

const KINDS = ['expense', 'income', 'refund', 'invoice', 'contract', 'investment'] as const
type Kind = (typeof KINDS)[number]
const KIND: Record<Kind, { label: string; icon: IconName }> = {
  expense: { label: 'add.expense', icon: 'arrow-up' },
  income: { label: 'add.income', icon: 'arrow-down' },
  refund: { label: 'add.refund', icon: 'refund' },
  invoice: { label: 'recordType.invoice', icon: 'receipt' },
  contract: { label: 'recordType.contract', icon: 'contract' },
  investment: { label: 'recordType.investment', icon: 'chart' },
}

const FORM: Record<Kind, FormName> = {
  expense: 'transaction',
  income: 'transaction',
  refund: 'transaction',
  invoice: 'invoice',
  contract: 'contract',
  investment: 'operation',
}

// The kind somebody records most is kept for as long as the app is open.
let lastKind: Kind = 'expense'

/** What is typed here is kept as it is typed, and found again after a look at
    another screen, an update or a phone that closed the app by itself. It goes
    when it is saved, or when somebody says so. */
function Composer() {
  const [before] = useState(currentDraft)
  const [kind, setKind] = useState(before?.kind as Kind ?? lastKind)
  const [text, setText] = useState(before?.text ?? '')
  const [step, setStep] = useState(before?.step ?? 'amount')
  const [opened, setOpened] = useState(before?.opened ?? false)
  const [slip, setSlip] = useState(0)
  const [filing, setFiling] = useState(false)
  const amount = useRef<HTMLInputElement>(null)
  /** What is in each form, also in those not on the screen now. */
  const forms = useRef(before?.forms ?? {})
  const keep = () => keepDraft({ kind, text, step, opened, forms: forms.current })
  useEffect(keep, [kind, text, step, opened])
  useEffect(() => hold(() => !!currentDraft()), [])
  // The forms answer to the slip, and not to a window: there is none to close.
  const [around] = useState(() => new Set<Changed>())
  const since = foundSince()

  const cents = parseAmount(text)
  const ready = cents !== null && cents > 0
  const { note, wrong } = amountNote(text)

  // A mouse means there is a keyboard to type the amount with. On a phone the
  // pad is right there, and taking the focus would only be in the way.
  useEffect(() => {
    if (step === 'amount' && window.matchMedia('(pointer: fine)').matches) amount.current?.focus()
  }, [step, slip])

  const next = () => {
    if (!ready) return
    setOpened(true)
    setStep('details')
  }
  const startOver = () => {
    forms.current = {}
    dropDraft()
    setText('')
    setStep('amount')
    setOpened(false)
    setSlip((number) => number + 1)
  }
  const filed = (message: string) => {
    toast(message)
    setFiling(true)
    window.setTimeout(() => {
      setFiling(false)
      startOver()
      window.scrollTo(0, 0)
    }, 380)
  }

  const aside = <Button onClick={startOver}>{t('add.discard')}</Button>
  const form = {
    cents,
    aside,
    onSaved: filed,
    draft: forms.current[FORM[kind]],
    onDraft: (values: Values | null) => {
      if (!values) return dropDraft()
      forms.current = { ...forms.current, [FORM[kind]]: values }
      keep()
    },
  }

  return (
    <section className="slip" data-tearing={filing || undefined}>
      {since ? (
        <div className="slip__found">
          <p>{t('draft.found', { when: when(since) })}</p>
          <button type="button" className="link" onClick={startOver}>{t('draft.startAgain')}</button>
        </div>
      ) : null}
      <div className="slip__head">
        <Segmented
          label={t('add.kind')}
          wrap
          className="slip__kinds"
          options={KINDS.map((value) => ({
            value, label: t(KIND[value].label), icon: KIND[value].icon,
          }))}
          value={kind}
          onChange={(value) => {
            lastKind = value
            setKind(value)
          }}
        />
      </div>

      <div className="slip__value">
        <label className="legend slip__legend" htmlFor="amount">{t('add.amount')}</label>
        <div className="slip__amount-line" aria-hidden><BigAmount cents={cents} /></div>
        {/* What is typed, sums included. No keyboard comes up for it on a phone:
            the pad is the keyboard. */}
        <input
          id="amount"
          ref={amount}
          className="slip__expr code"
          inputMode="none"
          autoComplete="off"
          placeholder={t('add.typeAmount', { sep: decimalSeparator })}
          aria-invalid={wrong || undefined}
          aria-describedby="amount-note"
          readOnly={step === 'details'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') next() }}
        />
        <p id="amount-note" className="slip__note" data-wrong={wrong || undefined} role="status">
          {wrong ? note : <span className="sr-only">{note}</span>}
        </p>
      </div>

      <div className="slip__perf" />

      {step === 'amount' ? (
        <div className="slip__pad">
          <Keypad onKey={(key) => setText((current) => pressKey(current, key))} />
          <button type="button" className="key key--commit" disabled={!ready} onClick={next}>
            {t('add.next')}
            <Icon name="arrow-right" size={16} />
          </button>
        </div>
      ) : null}
      {/* Hidden rather than taken away while the amount is being changed: what is
          filled in already stays filled in. */}
      {opened ? (
        <div className="slip__details" hidden={step === 'amount'}>
          <button type="button" className="back" onClick={() => setStep('amount')}>
            <Icon name="chevron-left" size={14} />
            {t('add.changeAmount')}
          </button>
          <Around value={around}><Details key={slip} kind={kind} form={form} /></Around>
        </div>
      ) : null}
    </section>
  )
}

function Details({ kind, form }: {
  kind: Kind
  form: {
    cents: number | null
    aside: ReactNode
    onSaved: (message: string) => void
    draft?: Values
    onDraft: (values: Values | null) => void
  }
}) {
  if (kind === 'invoice') return <InvoiceForm {...form} />
  if (kind === 'contract') return <ContractForm {...form} />
  if (kind === 'investment') return <OperationForm {...form} />
  // One form for the three, so that changing your mind about which keeps the rest.
  return <TransactionForm {...form} kind={kind} />
}

const parts = new Intl.NumberFormat(getLocale(), {
  style: 'currency', currency: getCurrency(), useGrouping: 'always',
})

function BigAmount({ cents }: { cents: number | null }) {
  const formatted = parts.formatToParts((cents ?? 0) / 100)
  const cut = formatted.findIndex((part) => part.type === 'decimal')
  const text = (some: Intl.NumberFormatPart[], ...types: string[]) => (
    some.filter((part) => types.includes(part.type)).map((part) => part.value).join(''))
  const whole = text(formatted, 'minusSign', 'integer', 'group')
  return (
    <span className="amount-display" data-empty={cents === null || undefined} data-long={whole.length > 7 || undefined}>
      <span className="amount-display__symbol">{currencySymbol}</span>
      <span>{whole}</span>
      {cut < 0 ? null : (
        <span className="amount-display__cents">{text(formatted.slice(cut), 'decimal', 'fraction')}</span>
      )}
    </span>
  )
}

const PAD: { key: string; shown?: string; says?: string }[] = [
  { key: '7' }, { key: '8' }, { key: '9' }, { key: 'delete', says: 'add.key.delete' },
  { key: '4' }, { key: '5' }, { key: '6' }, { key: '/', shown: '÷', says: 'add.key.divide' },
  { key: '1' }, { key: '2' }, { key: '3' }, { key: '*', shown: '×', says: 'add.key.times' },
  { key: decimalSeparator }, { key: '0' },
  { key: '-', shown: '−', says: 'add.key.minus' }, { key: '+', says: 'add.key.plus' },
]

function Keypad({ onKey }: { onKey: (key: string) => void }) {
  return (
    <div className="keypad" role="group" aria-label={t('add.keypad')}>
      {PAD.map(({ key, shown, says }) => (
        <button
          key={key}
          type="button"
          className={says && key !== 'delete' ? 'key key--op' : 'key'}
          aria-label={says ? t(says) : undefined}
          onClick={() => onKey(key)}
        >
          {key === 'delete' ? <Icon name="backspace" size={20} /> : shown ?? key}
        </button>
      ))}
    </div>
  )
}

/* --- instead of the slip -------------------------------------------------- */

function NobodyYet() {
  // Until the server has answered once, whether there is anybody is not known.
  if (!useConnection().syncedAt) {
    return (
      <section className="slip">
        <div className="slip__details">
          <h2>{t('add.firstSync.title')}</h2>
          <p className="prose">{t('add.firstSync.says')}</p>
        </div>
      </section>
    )
  }
  return (
    <section className="slip">
      <div className="slip__details">
        <h2>{t('settings.members.title')}</h2>
        <p className="prose">{t('add.noMembersBanner')}</p>
        <div>
          <Button variant="primary" icon="people" onClick={() => go('settings')}>{t('nav.settings')}</Button>
        </div>
      </div>
    </section>
  )
}

const TO_READ: [Route, IconName, string][] = [
  ['movements', 'ledger', 'ledger'], ['stats', 'stats', 'stats'], ['investments', 'wallet', 'investments'],
]

function ReadOnly() {
  return (
    <div className="stack entry-read">
      <ReadOnlyNote />
      <Panel title={t('add.readOnly.can')}>
        <ul>
          {TO_READ.map(([route, icon, key]) => (
            <li key={route}>
              <button type="button" className="row" onClick={() => go(route)}>
                <Glyph name={icon} />
                <span>
                  <span className="row__title">{t(`nav.${route}`)}</span>
                  <span className="field-hint">{t(`add.readOnly.${key}`)}</span>
                </span>
                <Icon name="chevron-right" size={16} />
              </button>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

/* --- repetitions about to stop --------------------------------------------
   This is the screen the household opens every day, so it is where the notice
   has the best chance of being seen in time. It gives the whole count and only
   the first few, or it would push the slip off the screen.
   -------------------------------------------------------------------------- */

const NOTICES = 2

function Renewals() {
  const replica = useReplica()
  const [ending, setEnding] = useState<Recurrence[]>([])
  const [reviewing, setReviewing] = useState<Recurrence | null>(null)

  useEffect(() => {
    let wanted = true
    expiringRecurrences().then((found) => { if (wanted) setEnding(found as Recurrence[]) })
    return () => { wanted = false }
  }, [replica])

  if (!ending.length) return null
  const later = async (rec: Recurrence) => {
    await snoozeRenewal(rec.id)
    setEnding((current) => current.filter((one) => one.id !== rec.id))
  }
  return (
    <section className="notice notice--list">
      <h2 className="notice__title">{t('recurrence.notice.title', { count: ending.length })}</h2>
      <ul>
        {ending.slice(0, NOTICES).map((rec) => {
          const last = lastOccurrence(rec) as string | null
          return (
            <li key={rec.id}>
              <p>
                <strong>{recurrenceTitle(rec, replica)}</strong>
                {' · '}
                {[
                  frequencyLabel(rec.frequency),
                  formatMoney(sizeOf(rec.template)),
                  last
                    ? t('recurrence.notice.lastOn', { date: formatDate(last) })
                    : t('recurrence.notice.noneLeft'),
                ].join(' · ')}
              </p>
              <div className="picks">
                <Button size="sm" onClick={() => setReviewing(rec)}>{t('recurrence.notice.review')}</Button>
                <Button size="sm" variant="quiet" onClick={() => later(rec)}>{t('recurrence.notice.later')}</Button>
              </div>
            </li>
          )
        })}
      </ul>
      {ending.length > NOTICES ? (
        <a className="link" href="#/settings">
          {t('recurrence.notice.more', { count: ending.length - NOTICES })}
        </a>
      ) : null}
      {reviewing ? <RecurrenceSheet rec={reviewing} onClose={() => setReviewing(null)} /> : null}
    </section>
  )
}

/* --- what was recorded today ---------------------------------------------- */

/** By when it was entered, not by its date: a receipt from last week entered now
    belongs here. What a repetition writes was entered by nobody. */
function enteredToday({ transactions, invoices, contracts }: Replica): LedgerEntry[] {
  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  const from = midnight.toISOString()
  const recent = <T extends { created_at: string }>(rows: T[]) => rows.filter((row) => row.created_at >= from)
  return [
    ...recent(transactions).map((row): LedgerEntry => ({ type: 'transaction', row })),
    ...recent(invoices).map((row): LedgerEntry => ({ type: 'invoice', row })),
    ...recent(contracts).map((row): LedgerEntry => ({ type: 'contract', row })),
  ].sort((a, b) => b.row.created_at.localeCompare(a.row.created_at))
}

const TODAY = 8

function Today() {
  const entries = enteredToday(useReplica())
  const [editing, setEditing] = useState<LedgerEntry | null>(null)
  return (
    <Panel
      title={t('add.recordToday', { count: entries.length })}
      action={<a className="link" href="#/movements">{t('add.wholeLedger')}</a>}
    >
      {entries.length ? (
        <ul>
          {entries.slice(0, TODAY).map((entry) => (
            <li key={entry.row.id} className="stub-row">
              <LedgerRow entry={entry} onOpen={() => setEditing(entry)} />
            </li>
          ))}
        </ul>
      ) : <p className="prose quiet panel--pad">{t('add.nothingToday')}</p>}
      {editing ? (
        <EntryEditor
          entry={{ table: TABLE[editing.type], row: editing.row } as EditableEntry}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Panel>
  )
}
