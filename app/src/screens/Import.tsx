import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../core/i18n.js'
import {
  guessLayout, isComplete, orderOf, readDay, readItems, type How, type Item, type Layout, type Table,
} from '../core/statement.js'
import { hold } from '../core/unsaved.js'
import { formatDate, formatDateLong } from '../core/util.js'
import { Icon } from '../components/Icon'
import { Button, Confirm, Field, Panel, Segmented, Select } from '../components/ui'
import { useForm } from '../forms/useForm'
import { useCanEdit } from '../state/budget'
import { knownLayout, lastImport, read, takeBack, type Import, type Reading } from '../state/imports'
import { useReplica } from '../state/replica'
import { toast } from '../state/toast'
import { ImportEntries } from './ImportEntries'
import { FileLine, FilePicker, flowsOf, MovementLine, type OnRead, type Work } from './ImportParts'

/* What was chosen is still there after a look at another screen, for as long as
   the app is open: filing a month of names takes a while. */
const kept: { work: Work | null } = { work: null }
/** Something was filed, ticked or given to somebody. A file only looked at is
    nothing to lose, and there is no button to say so. */
const worked = () => !!kept.work?.worked
hold(worked, worked)

export function ImportScreen({ onClose }: { onClose: () => void }) {
  const replica = useReplica()
  const editable = useCanEdit()
  const [work, setWork] = useState(kept.work)
  const [columns, setColumns] = useState(false)
  useEffect(() => { kept.work = work })
  useEffect(() => hold(() => !!kept.work), [])

  const step = !work ? 'file' : !work.reading || columns ? 'columns' : 'entries'
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [step])

  const start = async (file: string, table: Table) => {
    const known = await knownLayout(table)
    const layout = known ?? guessLayout(table)
    setColumns(false)
    setWork({
      file,
      table,
      layout,
      reading: known && isComplete(known) ? await read(table, known, replica) : null,
      ticks: new Map(),
      people: replica.users.map((user) => user.id),
    })
  }

  if (!editable) return null
  return (
    <div className="page page--narrow">
      <div className="stack stack--close">
        <button type="button" className="back" onClick={onClose}>
          <Icon name="chevron-left" size={16} />
          {t('nav.movements')}
        </button>
        <h1 className="page-title" ref={heading} tabIndex={-1}>{t('import.title')}</h1>
      </div>
      {step === 'file' ? <ChooseFile onRead={start} /> : null}
      {step === 'columns' ? (
        <ChooseColumns
          work={work!}
          onRead={start}
          onDone={async (layout) => {
            const reading = await read(work!.table, layout, replica)
            setColumns(false)
            setWork({ ...work!, layout, reading, ticks: new Map() })
          }}
        />
      ) : null}
      {step === 'entries' ? (
        <ImportEntries
          work={work as Work & { reading: Reading }}
          onChange={(next) => setWork({ ...next, worked: true })}
          onColumns={() => setColumns(true)}
          onRead={start}
          onDone={() => {
            kept.work = null
            setWork(null)
            onClose()
          }}
        />
      ) : null}
    </div>
  )
}

/* --- the file ------------------------------------------------------------- */

function ChooseFile({ onRead }: { onRead: OnRead }) {
  const { transactions } = useReplica()
  const [last, setLast] = useState<Import | null>(null)
  const [asking, setAsking] = useState(false)
  const { once } = useForm()
  useEffect(() => { lastImport().then(setLast) }, [])
  const left = useMemo(() => {
    const ids = new Set(last?.undone ? [] : last?.ids)
    return transactions.filter((row) => ids.has(row.id)).length
  }, [last, transactions])
  return (
    <>
      <Panel bodyClassName="panel--pad stack">
        <p className="prose">{t('import.intro')}</p>
        <FilePicker label={t('import.choose')} primary onRead={onRead} />
      </Panel>
      {last && left ? (
        <Panel title={t('import.last')} bodyClassName="panel--pad stack">
          <p className="prose">
            {t('import.lastFacts', { file: last.file, date: formatDate(last.day), count: left })}
          </p>
          <div className="acts">
            <Button icon="refund" onClick={() => setAsking(true)}>{t('import.takeBack')}</Button>
          </div>
        </Panel>
      ) : null}
      {asking ? (
        <Confirm
          title={t('import.takeBack')}
          says={t('import.takeBackSays', { file: last!.file, count: left })}
          action={t('import.takeBackDo', { count: left })}
          onClose={() => setAsking(false)}
          onConfirm={() => once(async () => {
            const count = await takeBack(last!)
            setAsking(false)
            setLast(await lastImport())
            toast(t('import.takenBack', { count }))
          })}
        />
      ) : null}
    </>
  )
}

/* --- the columns ----------------------------------------------------------- */

const HOWS: How[] = ['signed', 'flipped', 'two', 'marked']
const SHOWN = 4

function ChooseColumns({ work, onRead, onDone }: {
  work: Work
  onRead: OnRead
  onDone: (layout: Layout) => Promise<void>
}) {
  const { table } = work
  const [layout, setLayout] = useState(work.layout)
  // Another file was chosen from here.
  const [of, setOf] = useState(table)
  if (of !== table) {
    setOf(table)
    setLayout(work.layout)
  }
  const { root, errors, passes, saving, once } = useForm()
  const set = (patch: Partial<Layout>) => setLayout({ ...layout, ...patch })
  const days = useMemo(() => table.rows.map((row) => row[layout.day]), [table, layout.day])
  const unsure = useMemo(() => (orderOf(days).sure ? undefined
    : days.find((cell) => readDay(cell, 'dmy') !== readDay(cell, 'mdy'))), [days])
  const items = useMemo(() => (isComplete(layout) ? readItems(table, layout) : []), [table, layout])
  const good = items.filter((item) => !item.problem)

  const title = (index: number) => {
    const { title: written, sample } = table.columns.find((one) => one.index === index)!
    const name = written || t('import.column', { number: index + 1 })
    const example = sample.length > 24 ? `${sample.slice(0, 24)}…` : sample
    return example ? t('import.columnSample', { name, example }) : name
  }
  const column = (key: 'day' | 'amount' | 'other' | 'name' | 'details', label: string) => (
    <Field label={label} name={key} error={errors[key]}>
      {(control) => (
        <Select {...control} value={layout[key]} onChange={(event) => set({ [key]: Number(event.target.value) })}>
          <option value={-1}>{t(key === 'details' ? 'import.noColumn' : 'import.chooseColumn')}</option>
          {table.columns.map(({ index }) => <option key={index} value={index}>{title(index)}</option>)}
        </Select>
      )}
    </Field>
  )
  const paired = layout.how === 'two' || layout.how === 'marked'
  const submit = () => once(async () => {
    const chosen = (index: number) => index >= 0
    if (!passes([
      ['day', chosen(layout.day), t('import.error.column')],
      ['amount', chosen(layout.amount), t('import.error.column')],
      ['other', !paired || (chosen(layout.other) && layout.other !== layout.amount),
        t(chosen(layout.other) ? 'import.error.sameColumn' : 'import.error.column')],
      ['name', chosen(layout.name), t('import.error.column')],
    ])) return
    if (!good.length) return toast(t('import.readsNothing'), 'err')
    await onDone(layout)
  })

  return (
    <>
      <FileLine file={work.file} onRead={onRead} />
      <Panel title={t('import.columns')} bodyClassName="panel--pad">
        <div className="form" ref={root}>
          <p className="quiet">{t('import.columnsHint')}</p>
          <div className="import-columns">
            {column('day', t('import.col.day'))}
            {unsure === undefined ? null : (
              <Field label={t('import.col.order', { date: String(unsure) })}>
                <Segmented
                  wrap
                  options={(['dmy', 'mdy'] as const).map((order) => (
                    { value: order, label: formatDateLong(readDay(unsure, order)) }))}
                  value={layout.order}
                  onChange={(order) => set({ order })}
                />
              </Field>
            )}
            <Field label={t('import.col.how')}>
              {(control) => (
                <Select
                  {...control}
                  value={layout.how}
                  onChange={(event) => set({ how: event.target.value as How })}
                >
                  {HOWS.map((how) => <option key={how} value={how}>{t(`import.how.${how}`)}</option>)}
                </Select>
              )}
            </Field>
            {column('amount', t(layout.how === 'two' ? 'import.col.out' : 'import.col.amount'))}
            {paired ? column('other', t(layout.how === 'two' ? 'import.col.in' : 'import.col.mark')) : null}
            {column('name', t('import.col.name'))}
            {column('details', t('import.col.details'))}
          </div>
          <Sample items={good} />
          <div className="form__foot">
            <Button variant="primary" loading={saving} onClick={submit}>{t('import.continue')}</Button>
          </div>
        </div>
      </Panel>
    </>
  )
}

/** The first lines as they are read this way: the one thing that tells whether
    the columns are right. */
function Sample({ items }: { items: Item[] }) {
  const days = items.map((item) => item.day).sort()
  return (
    <section className="import-sample">
      <h3 className="legend">{t('import.reads')}</h3>
      <p className="quiet" aria-live="polite">
        {items.length ? [
          t('import.span', { count: items.length, from: formatDate(days[0]), to: formatDate(days.at(-1)) }),
          flowsOf(items),
        ].join(' ') : t('import.readsNothing')}
      </p>
      {items.length ? (
        <ul className="sheet">
          {items.slice(0, SHOWN).map((item) => (
            <li key={item.line}><MovementLine item={item} /></li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
