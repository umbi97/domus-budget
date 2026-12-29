import { useEffect, useMemo, useState } from 'react'
import { bucketize, buildFlows, byCategory, chartWindow, flowsBetween, sumBy } from '../core/flows.js'
import { t } from '../core/i18n.js'
import { change, periodBefore, periodOf, PRESETS } from '../core/periods.js'
import { formatDate, formatDateLong, formatMoney, formatPercent } from '../core/util.js'
import {
  ChartPanel, InAndOut, inAndOutKeys, LineChart, RankedBars, SERIES, type Line, type Month, type Ranked,
} from '../components/charts'
import { Button, Chip, Dialog, EmptyState, Field, Glyph, Input, MemberMark, Panel, Segmented } from '../components/ui'
import { PeopleField } from '../forms/fields'
import { signed, signedPercent } from '../lib/labels'
import { useReplica } from '../state/replica'
import type { Direction, Replica } from '../state/types'
import { openLedger } from './Ledger'

interface Period { from: string; to: string }
interface Flow {
  date: string
  cents: number
  kind: Direction
  source: 'transaction' | 'invoice' | 'contract'
  category?: string
  subcategory?: string
}
interface Group {
  key: string
  source: Flow['source']
  category?: string
  cents: number
  subcategories: Map<string, number>
}
type Grain = 'month' | 'quad' | 'year'
/** A category, or one subcategory of it. Its ink is its own for as long as it is
    drawn: taking another series away must not repaint this one. */
interface Followed { category: string; subcategory?: string; ink: number }

const MOST = SERIES.length

const kept = {
  preset: '30d',
  custom: null as Period | null,
  person: '',
  kind: 'expense' as Direction,
  grain: 'month' as Grain,
  followed: null as Followed[] | null,
  withTotal: true,
}

export function StatsScreen() {
  const replica = useReplica()
  const { transactions, invoices, contracts } = replica
  const [preset, setPreset] = useState(kept.preset)
  const [custom, setCustom] = useState(kept.custom)
  const [person, setPerson] = useState(kept.person)
  useEffect(() => { Object.assign(kept, { preset, custom, person }) })

  const period: Period = periodOf(preset, custom)
  const { from, to } = period
  const before: Period = periodBefore(preset, period)
  const flows: Flow[] = useMemo(
    () => buildFlows(transactions, invoices, contracts, person) as Flow[],
    [transactions, invoices, contracts, person],
  )
  const now = flowsBetween(flows, period) as Flow[]
  const then = flowsBetween(flows, before) as Flow[]
  const months = whole(period, 'month', preset)
  const monthly = bucketize(flows, months, 'month') as Month[]

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('nav.stats')}</h1>
          <p className="quiet">{formatDateLong(from)} – {formatDateLong(to)}</p>
        </div>
      </div>

      <div className="scope">
        <PeriodField
          preset={preset}
          period={period}
          onPreset={(next) => {
            // What is on screen is where choosing by hand starts from.
            setCustom(period)
            setPreset(next)
          }}
          onDates={(next) => {
            setCustom(next)
            setPreset('custom')
          }}
        />
        <PeopleField
          label={t('stats.user.label')}
          name="person"
          single
          household={t('stats.user.everyone')}
          value={[person]}
          onChange={([id]) => setPerson(id)}
        />
      </div>

      <Totals now={now} before={then} yearly={preset === 'ytd' || preset === 'prev'} />
      <Unpaid person={person} />

      <div className="two-up">
        {monthly.length > 1 ? (
          <ChartPanel
            title={t('stats.byMonth')}
            note={note(months, period, monthly.some((month) => month.incomplete))}
            keys={inAndOutKeys()}
            table={{
              head: [t('stats.col.month'), t('stats.income'), t('stats.expenses'), t('stats.balance')],
              rows: monthly.map(({ label, income, expense }) => [
                label, formatMoney(income), formatMoney(expense), signed(income - expense),
              ]),
            }}
          >
            <InAndOut months={monthly} format={formatMoney} says={t('stats.byMonth')} />
          </ChartPanel>
        ) : null}
        <Categories now={now} before={then} />
        <Trend flows={flows} period={period} preset={preset} replica={replica} />
      </div>
    </div>
  )
}

const whole = (period: Period, grain: Grain, preset: string) => chartWindow(
  period, grain, { lastMonths: preset === '12m' ? 12 : 0 },
) as Period & { keys: string[] }

/** Said wherever a chart covers more days than were chosen, or its bars would
    look as if they fail to add up to the totals; and where the last is not over. */
function note(covered: Period, chosen: Period, unfinished: boolean) {
  const more = covered.from !== chosen.from || covered.to !== chosen.to
  return [
    more && t('stats.wholePeriods', { from: formatDate(covered.from), to: formatDate(covered.to) }),
    unfinished && t('stats.unfinished'),
  ].filter(Boolean).join(' ') || undefined
}

/* --- what it is about ----------------------------------------------------- */

function PeriodField({ preset, period, onPreset, onDates }: {
  preset: string
  period: Period
  onPreset: (preset: string) => void
  onDates: (period: Period) => void
}) {
  // Both ends are always in sight, whatever was chosen: they say what "last
  // month" is, and changing one is the quickest way to a period of your own.
  const [dates, setDates] = useState(period)
  useEffect(() => setDates({ from: period.from, to: period.to }), [period.from, period.to])
  const backwards = !!dates.from && !!dates.to && dates.from > dates.to
  const adjust = (patch: Partial<Period>) => {
    const next = { ...dates, ...patch }
    setDates(next)
    if (next.from && next.to && next.from <= next.to) onDates(next)
  }
  return (
    <Field label={t('stats.period.label')} error={backwards ? t('stats.period.order') : undefined}>
      <div className="stack stack--close">
        <Segmented
          wrap
          label={t('stats.period.label')}
          options={PRESETS.map((value) => ({ value, label: t(`stats.period.${value}`) }))}
          value={preset}
          onChange={onPreset}
        />
        <div className="pair scope__dates">
          <Input
            type="date"
            aria-label={t('stats.period.from')}
            value={dates.from}
            onChange={(event) => adjust({ from: event.target.value })}
          />
          <Input
            type="date"
            aria-label={t('stats.period.to')}
            value={dates.to}
            onChange={(event) => adjust({ to: event.target.value })}
          />
        </div>
      </div>
    </Field>
  )
}

/* --- what it adds up to --------------------------------------------------- */

function Totals({ now, before, yearly }: { now: Flow[]; before: Flow[]; yearly: boolean }) {
  const [income, expense] = [sumBy(now, 'income'), sumBy(now, 'expense')]
  const [incomeThen, expenseThen] = [sumBy(before, 'income'), sumBy(before, 'expense')]
  // Spending more than before is neither good nor bad by itself, so the movement
  // is written in ink: a sign and a figure.
  const cell = (label: string, value: string, moved: number | null, green?: boolean) => (
    <div className="total-cell">
      <span className="legend">{label}</span>
      <span className="total-cell__fig">
        <span className="total-cell__value" data-income={green || undefined}>{value}</span>
        <span className="total-cell__note">
          {moved === null
            ? t('stats.vsNothing')
            : t(yearly ? 'stats.vsYearBefore' : 'stats.vsPrevious', { percent: signedPercent(moved) })}
        </span>
      </span>
    </div>
  )
  const balance = income - expense
  return (
    <div className="total-strip total-strip--noted" role="status" aria-label={t('stats.summary')}>
      {cell(t('stats.income'), formatMoney(income), change(income, incomeThen), income > 0)}
      {cell(t('stats.expenses'), formatMoney(expense), change(expense, expenseThen))}
      {cell(t('stats.balance'), signed(balance), change(balance, incomeThen - expenseThen), balance > 0)}
    </div>
  )
}

/** Every one of them, whenever it was issued: owed is owed. */
function Unpaid({ person }: { person: string }) {
  const { invoices, users } = useReplica()
  const owed = invoices.filter((one) => !one.payment_date && (!person || one.user_id === person))
  if (!owed.length) return null
  const sum = (rows: typeof owed) => rows.reduce((total, one) => total + one.amount_cents, 0)
  const people = [...new Set(owed.map((one) => one.user_id))].map((id) => ({
    id, name: users.find((user) => user.id === id)?.name ?? '?', theirs: owed.filter((one) => one.user_id === id),
  }))
  return (
    <Panel
      title={t('stats.unpaidInvoices')}
      action={(
        <button
          type="button"
          className="link"
          onClick={() => openLedger('invoice', { paid: 'unpaid', ...(person ? { person } : {}) })}
        >
          {t('stats.unpaid.see')}
        </button>
      )}
    >
      {people.map(({ id, name, theirs }) => (
        <div className="owed" key={id}>
          <MemberMark id={id} size="sm" />
          <span>{name} · {t('stats.unpaidCount', { count: theirs.length })}</span>
          <span className="amount">{formatMoney(sum(theirs))}</span>
        </div>
      ))}
      <p className="chart-note">{t('stats.unpaid.says')}</p>
    </Panel>
  )
}

/* --- by category ---------------------------------------------------------- */

function Categories({ now, before }: { now: Flow[]; before: Flow[] }) {
  const { categories } = useReplica()
  const [kind, setKind] = useState(kept.kind)
  useEffect(() => { kept.kind = kind })
  const income = kind === 'income'

  // Grouped by what was recorded, not by today's list of categories: an entry
  // whose category was renamed elsewhere still counts, and so do invoices and
  // contracts, which have none.
  const total: number = sumBy(now, kind)
  const were = byCategory(before, kind) as Map<string, Group>
  const groups = ([...(byCategory(now, kind) as Map<string, Group>).values()])
    .filter((group) => group.cents > 0)
    .sort((a, b) => b.cents - a.cents)
  const moved = (group: Group) => {
    const ratio = change(group.cents, were.get(group.key)?.cents ?? 0)
    return ratio === null ? null : signedPercent(ratio)
  }
  const items = groups.map((group): Ranked => {
    const past = moved(group)
    return {
      id: group.key,
      name: groupName(group),
      cents: group.cents,
      share: group.cents / total,
      icon: group.source === 'transaction'
        ? <Glyph icon={categories.find((one) => one.name === group.category)?.icon} income={income} />
        : <Glyph name={group.source === 'invoice' ? 'receipt' : 'contract'} income />,
      also: past ? t('stats.vsPreviousShort', { percent: past }) : undefined,
      inside: [...group.subcategories]
        .filter(([, cents]) => cents > 0)
        .sort(([, a], [, b]) => b - a)
        .map(([name, cents]) => ({ id: name, name, cents, share: cents / total })),
    }
  })

  return (
    <div className="two-up__side">
      <ChartPanel
        title={t('stats.byCategory')}
        controls={(
          <Segmented
            label={t('stats.byCategory')}
            options={[
              { value: 'expense', label: t('stats.expenses') }, { value: 'income', label: t('stats.income') },
            ]}
            value={kind}
            onChange={setKind}
          />
        )}
        table={{
          head: [t('stats.col.category'), t('stats.col.amount'), t('stats.col.share'), t('stats.col.delta')],
          rows: groups.flatMap((group) => [
            [groupName(group), formatMoney(group.cents), formatPercent(group.cents / total),
              moved(group) ?? t('common.emptyValue')],
            ...[...group.subcategories].map(([name, cents]) => [
              `– ${name}`, formatMoney(cents), formatPercent(cents / total), '',
            ]),
          ]),
        }}
      >
        {items.length
          ? <RankedBars items={items} format={formatMoney} income={income} />
          : <EmptyState title={t('stats.noData')} says={t('stats.noData.says')} rows={2} />}
      </ChartPanel>
    </div>
  )
}

/** Invoices and contracts go by the names they have in the ledger. */
const groupName = ({ source, category }: Group) => (
  source === 'invoice' ? t('movements.tab.invoices')
    : source === 'contract' ? t('movements.tab.contracts') : category ?? '')

/* --- over time ------------------------------------------------------------ */

const nameOf = ({ category, subcategory }: Followed) => (
  subcategory ? `${category} · ${subcategory}` : category)
const same = (a: Omit<Followed, 'ink'>, b: Omit<Followed, 'ink'>) => (
  a.category === b.category && a.subcategory === b.subcategory)
const freeInk = (followed: Followed[]) => (
  SERIES.findIndex((_, ink) => !followed.some((one) => one.ink === ink)))

function Trend({ flows, period, preset, replica }: {
  flows: Flow[]
  period: Period
  preset: string
  replica: Replica
}) {
  const [grain, setGrain] = useState(kept.grain)
  const [chosen, setChosen] = useState(kept.followed)
  const [withTotal, setWithTotal] = useState(kept.withTotal)
  const [choosing, setChoosing] = useState(false)
  useEffect(() => { Object.assign(kept, { grain, followed: chosen, withTotal }) })

  const span = whole(period, grain, preset)
  const spent = (flowsBetween(flows, span) as Flow[]).filter((flow) => flow.kind === 'expense')

  // The three most is spent on, until somebody chooses others. Settled the first
  // time there is anything, or the lines would change places with the period.
  const most = ([...(byCategory(spent, 'expense') as Map<string, Group>).values()])
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 3)
    .map((group, ink): Followed => ({ category: group.category ?? '', ink }))
  const followed = chosen ?? most
  useEffect(() => { if (!chosen && most.length) setChosen(most) })

  const buckets = (rows: Flow[]) => bucketize(rows, span, grain) as Month[]
  const all = buckets(spent)
  const lines = followed.map((one): Line => ({
    id: nameOf(one),
    name: nameOf(one),
    color: SERIES[one.ink],
    values: buckets(spent.filter((flow) => flow.category === one.category
      && (!one.subcategory || flow.subcategory === one.subcategory))).map((bucket) => bucket.expense),
  }))
  if (withTotal) {
    lines.push({
      id: '', name: t('stats.totalExpenses'), color: 'var(--ink-3)', dashed: true, values: all.map((bucket) => bucket.expense),
    })
  }
  const unfinished = all[all.length - 1].incomplete

  return (
    <>
      <ChartPanel
        title={t('stats.overTime')}
        note={note(span, period, false)}
        controls={(
          <>
            <Segmented
              label={t('stats.grain')}
              options={[
                { value: 'month', label: t('stats.granularity.month') },
                { value: 'quad', label: t('stats.granularity.quarter') },
                { value: 'year', label: t('stats.granularity.year') },
              ]}
              value={grain}
              onChange={setGrain}
            />
            <div className="chips">
              {followed.map((one) => (
                <Chip
                  key={nameOf(one)}
                  removeLabel={t('stats.removeSeries', { name: nameOf(one) })}
                  onRemove={() => setChosen(followed.filter((other) => other !== one))}
                >
                  <span className="legend-key__swatch" style={{ background: SERIES[one.ink] }} aria-hidden />
                  {nameOf(one)}
                </Chip>
              ))}
              <button
                type="button"
                className="pick"
                aria-pressed={withTotal}
                onClick={() => setWithTotal(!withTotal)}
              >
                {t('stats.totalExpenses')}
              </button>
              <Button size="sm" icon="plus" onClick={() => setChoosing(true)}>{t('stats.addSeries')}</Button>
            </div>
          </>
        )}
        table={{
          head: [t('stats.col.period'), ...lines.map((line) => line.name)],
          rows: all.map((bucket, index) => [bucket.label, ...lines.map((line) => formatMoney(line.values[index]))]),
        }}
      >
        {lines.length && all.length > 1 ? (
          <LineChart
            labels={all.map((bucket) => bucket.label)}
            lines={lines}
            format={formatMoney}
            unfinished={unfinished}
            says={t('stats.overTime')}
          />
        ) : <p className="quiet">{t('stats.pickSeries')}</p>}
      </ChartPanel>
      {choosing ? (
        <SeriesSheet
          replica={replica}
          spent={flows}
          followed={followed}
          onClose={() => setChoosing(false)}
          onApply={(next) => {
            setChosen(next)
            setChoosing(false)
          }}
        />
      ) : null}
    </>
  )
}

function SeriesSheet({ replica, spent, followed, onApply, onClose }: {
  replica: Replica
  spent: Flow[]
  followed: Followed[]
  onApply: (followed: Followed[]) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(followed)
  // The categories there are, then those that only old entries still have.
  const offered = useMemo(() => {
    const all = new Map(replica.categories.map((one) => [one.name, new Set(one.subcategories)]))
    for (const { source, kind, category, subcategory } of spent) {
      if (source !== 'transaction' || kind !== 'expense') continue
      if (!all.has(category!)) all.set(category!, new Set())
      if (subcategory) all.get(category!)!.add(subcategory)
    }
    return [...all]
  }, [replica.categories, spent])

  const box = (one: Omit<Followed, 'ink'>, label: string) => {
    const on = draft.some((other) => same(one, other))
    return (
      <label className="check" key={label}>
        <input
          type="checkbox"
          checked={on}
          disabled={!on && draft.length >= MOST}
          onChange={() => setDraft(on
            ? draft.filter((other) => !same(one, other))
            : [...draft, { ...one, ink: freeInk(draft) }])}
        />
        <span>{label}</span>
      </label>
    )
  }
  return (
    <Dialog
      title={t('stats.seriesSheet')}
      onClose={onClose}
      footer={<Button variant="primary" block onClick={() => onApply(draft)}>{t('stats.apply')}</Button>}
    >
      <div className="stack">
        <p className="quiet">{t('stats.seriesHint', { max: MOST })}</p>
        {offered.map(([category, subcategories]) => (
          <div className="series" key={category} role="group" aria-label={category}>
            {box({ category }, category)}
            {subcategories.size ? (
              <div className="series__inside">
                {[...subcategories].map((subcategory) => box({ category, subcategory }, subcategory))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </Dialog>
  )
}
