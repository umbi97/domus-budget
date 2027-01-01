import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { axisTicks, nameEvery } from '../core/axis.js'
import { getLocale, t } from '../core/i18n.js'
import { formatPercent } from '../core/util.js'
import { Icon } from './Icon'

/* Colours are identity here, and follow the thing itself, never its rank: they
   are the six the palette was checked for, and there is no seventh. */
export const SERIES = [1, 2, 3, 4, 5, 6].map((slot) => `var(--series-${slot})`)

const short = new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 })
const onAxis = (cents: number) => short.format(cents / 100)

/* --- frame: a title, what is drawn, and the same figures as a table --------- */

export interface Key {
  name: string
  color: string
  dashed?: boolean
}

function Swatch({ color, dashed }: Omit<Key, 'name'>) {
  return (
    <span
      className="legend-key__swatch"
      style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)` : color }}
      aria-hidden
    />
  )
}

export function ChartPanel({ title, note, keys, table, controls, children }: {
  title: string
  note?: ReactNode
  keys?: Key[]
  table: { head: string[]; rows: ReactNode[][] }
  controls?: ReactNode
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="panel">
      <header className="panel-head">
        <h2 className="legend">{title}</h2>
        <button type="button" className="link" onClick={() => setAsTable(!asTable)}>
          {t(asTable ? 'stats.showChart' : 'stats.showTable')}
        </button>
      </header>
      {controls ? <div className="chart-controls">{controls}</div> : null}
      {asTable ? (
        <div className="scroll-x chart-table">
          <table className="data-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>{table.head.map((name, index) => <th key={index} scope="col">{name}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    column ? <td key={column}>{cell}</td> : <th key={column} scope="row">{cell}</th>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart-body">
          {keys ? (
            <ul className="legend-row">
              {keys.map((key) => (
                <li className="legend-key" key={key.name}>
                  <Swatch {...key} />
                  {key.name}
                </li>
              ))}
            </ul>
          ) : null}
          {children}
        </div>
      )}
      {note ? <p className="chart-note">{note}</p> : null}
    </section>
  )
}

/* --- plot: the axes, and the reading of one position across all the series -- */

interface Place {
  /** Where a position is, and how much room it has. */
  x: (index: number) => number
  band: number
  y: (cents: number) => number
  at: number | null
}

const HEIGHT = 240
const TOP = 10

/** In real pixels: a stretched drawing would stretch its hairlines and its type. */
function Plot({ labels, values, says, bands, reading, children }: {
  labels: string[]
  /** Everything that has to fit on the axis. */
  values: number[]
  says: string
  /** Bars stand in the middle of their share of the width; lines run edge to edge. */
  bands?: boolean
  reading: (index: number) => { title: string; rows: (Partial<Key> & { name: string; value: string })[] }
  children: (place: Place) => ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  // How wide a letter of the axes is, on average: they grow with the text size
  // chosen on the device.
  const [letter, setLetter] = useState(6.5)
  const [at, setAt] = useState<number | null>(null)
  const tipId = useId()
  useLayoutEffect(() => {
    const node = frame.current!
    const measure = () => {
      setWidth(node.clientWidth)
      setLetter(6.5 * parseFloat(getComputedStyle(document.documentElement).fontSize) / 16)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const count = labels.length
  const ticks: number[] = axisTicks(values)
  const [low, high] = [ticks[0], ticks[ticks.length - 1]]
  const left = Math.max(...ticks.map((tick) => onAxis(tick).length)) * letter + 10
  const plotWidth = width - left - 10
  // Under the plot the names have a line of their own, as tall as the letters are.
  const grown = letter / 6.5
  const plotHeight = HEIGHT - TOP - (9.5 + 16.5 * grown)
  const band = plotWidth / count
  const x = (index: number) => left + (bands ? (index + 0.5) * band : (index / Math.max(1, count - 1)) * plotWidth)
  const y = (cents: number) => TOP + ((high - cents) / (high - low)) * plotHeight

  // The first and the last name under a line stay inside the drawing, so they
  // reach further towards their neighbours than the others.
  const anchor = (index: number) => (
    bands ? 'middle' : index === count - 1 ? 'end' : index ? 'middle' : 'start')
  const step: number = nameEvery(labels.map((label, index) => {
    const wide = label.length * letter
    const from = x(index) - { start: 0, middle: wide / 2, end: wide }[anchor(index)]
    return { from, to: from + wide }
  }), 12)

  const point = (clientX: number) => {
    const from = frame.current!.getBoundingClientRect().left + left
    const share = (clientX - from) / plotWidth
    const index = bands ? Math.floor(share * count) : Math.round(share * (count - 1))
    setAt(Math.max(0, Math.min(count - 1, index)))
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const now = at ?? count - 1
    const next = {
      ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: count - 1,
    }[event.key]
    if (event.key === 'Escape') setAt(null)
    if (next === undefined) return
    event.preventDefault()
    setAt(Math.max(0, Math.min(count - 1, next)))
  }

  const read = at === null || at >= count ? null : { index: at, ...reading(at) }
  const onTheRight = read !== null && x(read.index) > width / 2

  return (
    <div
      className="chart"
      ref={frame}
      style={{ height: HEIGHT }}
      role="group"
      aria-label={says}
      aria-describedby={read ? tipId : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.currentTarget.matches(':focus-visible')) setAt(count - 1)
      }}
      onBlur={() => setAt(null)}
      onPointerDown={(event) => point(event.clientX)}
      onPointerMove={(event) => point(event.clientX)}
      // A finger that has been lifted left its reading there to be read.
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setAt(null) }}
    >
      {plotWidth > 80 ? (
        <svg width={width} height={HEIGHT} aria-hidden>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className={tick ? 'chart__grid' : 'chart__axis'} x1={left} x2={left + plotWidth} y1={y(tick)} y2={y(tick)} />
              <text className="chart__label" x={left - 8} y={y(tick) + 3.5 * grown} textAnchor="end">{onAxis(tick)}</text>
            </g>
          ))}
          {labels.map((label, index) => ((count - 1 - index) % step ? null : (
            <text
              key={index}
              className="chart__label"
              x={x(index)}
              y={HEIGHT - 8}
              textAnchor={anchor(index)}
            >
              {label}
            </text>
          )))}
          {read ? (
            bands
              ? <rect className="chart__band" x={x(read.index) - band / 2} width={band} y={TOP} height={plotHeight} />
              : <line className="chart__crosshair" x1={x(read.index)} x2={x(read.index)} y1={TOP} y2={TOP + plotHeight} />
          ) : null}
          {children({ x, y, band, at: read?.index ?? null })}
        </svg>
      ) : null}
      <div id={tipId} aria-live="polite">
        {read ? (
          <div
            className="chart-tip"
            style={onTheRight
              ? { right: width - x(read.index) + 12, maxWidth: x(read.index) - 12 }
              : { left: x(read.index) + 12, maxWidth: width - x(read.index) - 12 }}
          >
            <p className="legend">{read.title}</p>
            {read.rows.map((row) => (
              <p className="chart-tip__row" key={row.name}>
                <span className="chart-tip__key">
                  {row.color ? <Swatch color={row.color} dashed={row.dashed} /> : null}
                  <span className="chart-tip__name">{row.name}</span>
                </span>
                <span className="chart-tip__value">{row.value}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

const Dot = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <circle className="chart__dot" cx={x} cy={y} r={4.5} fill={color} />
)

/* --- lines: several things over the same time -------------------------------- */

export interface Line extends Key {
  id: string
  values: number[]
  /** A pale wash down to zero, under the one line the chart is about. */
  filled?: boolean
}

const path = (points: [number, number][]) => (
  points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''))

export function LineChart({ labels, lines, format, unfinished, says, more }: {
  labels: string[]
  lines: Line[]
  format: (cents: number) => string
  /** The last position is still going on: the way to it is drawn broken. */
  unfinished?: boolean
  says: string
  /** What else to read out at one position, under the lines themselves. */
  more?: (index: number) => { name: string; value: string }[]
}) {
  const last = labels.length - 1
  return (
    <Plot
      labels={labels}
      values={lines.flatMap((line) => line.values)}
      says={says}
      reading={(index) => ({
        title: labels[index] + (unfinished && index === last ? ` · ${t('stats.soFar')}` : ''),
        rows: [
          ...lines.map(({ values, ...key }) => ({ ...key, value: format(values[index]) })),
          ...(more?.(index) ?? []),
        ],
      })}
    >
      {({ x, y, at }) => lines.map(({ id, values, color, dashed, filled }) => {
        const points = values.map((cents, index): [number, number] => [x(index), y(cents)])
        const done = unfinished ? points.slice(0, -1) : points
        return (
          <g key={id}>
            {filled ? (
              <path
                d={`${path(points)}L${x(last).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`}
                fill={color}
                fillOpacity={0.1}
              />
            ) : null}
            <path className="chart__series" d={path(done)} stroke={color} strokeDasharray={dashed ? '6 4' : undefined} />
            {unfinished ? (
              <path className="chart__series" d={path(points.slice(-2))} stroke={color} strokeDasharray="2 5" />
            ) : null}
            <Dot x={x(at ?? last)} y={y(values[at ?? last])} color={color} />
          </g>
        )
      })}
    </Plot>
  )
}

/* --- income beside expenses, and what is left -------------------------------- */

export interface Month {
  key: string
  label: string
  income: number
  expense: number
  incomplete: boolean
}

const IN_AND_OUT = {
  income: { color: 'var(--green)' },
  expense: { color: 'var(--ink-3)' },
  balance: { color: 'var(--cyan-deep)' },
}

export const inAndOutKeys = (): Key[] => [
  { name: t('stats.income'), ...IN_AND_OUT.income },
  { name: t('stats.expenses'), ...IN_AND_OUT.expense },
  { name: t('stats.balance'), ...IN_AND_OUT.balance },
]

export function InAndOut({ months, format, says }: {
  months: Month[]
  format: (cents: number) => string
  says: string
}) {
  const [income, expense, balance] = inAndOutKeys()
  const left = months.map((month) => month.income - month.expense)
  return (
    <Plot
      bands
      labels={months.map((month) => month.label)}
      values={[...months.flatMap((month) => [month.income, month.expense]), ...left]}
      says={says}
      reading={(index) => {
        const month = months[index]
        return {
          title: month.label + (month.incomplete ? ` · ${t('stats.soFar')}` : ''),
          rows: [
            { ...income, value: format(month.income) },
            { ...expense, value: format(month.expense) },
            { ...balance, value: format(left[index]) },
          ],
        }
      }}
    >
      {({ x, y, band }) => {
        const wide = Math.min(24, Math.max(3, band * 0.36))
        // Up from zero, or down where refunds were more than what was spent.
        const bar = (from: number, cents: number) => {
          const height = Math.abs(y(0) - y(cents))
          const round = Math.min(4, height, wide / 2)
          const up = cents < 0 ? -1 : 1
          return `M${from},${y(0)}v${-up * (height - round)}q0,${-up * round} ${round},${-up * round}h${wide - 2 * round}q${round},0 ${round},${up * round}v${up * (height - round)}Z`
        }
        return (
          <>
            {months.map((month, index) => (
              <g key={month.key} opacity={month.incomplete ? 0.5 : 1}>
                <path d={bar(x(index) - wide - 1, month.income)} fill={income.color} />
                <path d={bar(x(index) + 1, month.expense)} fill={expense.color} />
              </g>
            ))}
            {months.slice(1).map((month, index) => (
              <path
                key={month.key}
                className="chart__series"
                d={path([[x(index), y(left[index])], [x(index + 1), y(left[index + 1])]])}
                stroke={balance.color}
                strokeDasharray={month.incomplete ? '2 5' : undefined}
              />
            ))}
            {months.map((month, index) => (
              <Dot key={month.key} x={x(index)} y={y(left[index])} color={balance.color} />
            ))}
          </>
        )
      }}
    </Plot>
  )
}

/* --- ranked bars: how big, and how much of the whole ------------------------
   One hue, because length already says it. There is no ring anywhere in the app:
   nobody should have to compare angles.
   -------------------------------------------------------------------------- */

export interface Ranked {
  id: string
  name: string
  cents: number
  /** Null for what is no part of the whole: it has no bar and no percentage. */
  share: number | null
  icon?: ReactNode
  /** Beside the share: how it moved, or how many there are. */
  also?: string
  /** What it is made of, shown when it is opened. */
  inside?: Ranked[]
}

export function RankedBars({ items, format, income }: {
  items: Ranked[]
  format: (cents: number) => string
  income?: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <ul
      className="ranked"
      data-income={income || undefined}
      data-opens={items.some((item) => item.inside?.length) || undefined}
    >
      {items.map((item) => {
        const { inside } = item
        const opened = open === item.id && !!inside
        return (
          <li key={item.id}>
            {inside?.length ? (
              <button
                type="button"
                className="ranked__row"
                aria-expanded={opened}
                onClick={() => setOpen(opened ? null : item.id)}
              >
                {item.icon}
                <Bar item={item} format={format} />
                <Icon name="chevron-down" size={14} />
              </button>
            ) : (
              <div className="ranked__row">
                {item.icon}
                <Bar item={item} format={format} />
              </div>
            )}
            {opened ? (
              <ul className="ranked__inside">
                {inside.map((part) => (
                  <li key={part.id} className="ranked__row"><Bar item={part} format={format} /></li>
                ))}
              </ul>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function Bar({ item, format }: { item: Ranked; format: (cents: number) => string }) {
  return (
    <span className="ranked__body">
      <span className="ranked__top">
        <span className="ranked__name">{item.name}</span>
        <span className="ranked__value">{format(item.cents)}</span>
      </span>
      <span className="ranked__track" aria-hidden>
        {item.share === null ? null : (
          <span className="ranked__fill" style={{ width: `${Math.max(0.5, item.share * 100)}%` }} />
        )}
      </span>
      <span className="ranked__meta">
        {item.share === null ? null : <span>{formatPercent(item.share)}</span>}
        {item.also ? <span>{item.also}</span> : null}
      </span>
    </span>
  )
}
