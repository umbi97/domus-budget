import { useCallback, useId, useMemo, useState, type ReactNode } from 'react'
import { filed } from '../core/categories.js'
import { getCurrency, t } from '../core/i18n.js'
import {
  findings, setApart, type Finding, type Group, type Movement,
} from '../core/importing.js'
import { formatDate, todayIso } from '../core/util.js'
import { Icon } from '../components/Icon'
import { Button, Field, Glyph, Input, Panel, Segmented, Select } from '../components/ui'
import { PeopleField } from '../forms/fields'
import { useForm } from '../forms/useForm'
import { describe, signed, type Entry } from '../lib/labels'
import { add, placeNow, takeBack, type Reading } from '../state/imports'
import { useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { Replica } from '../state/types'
import { FileLine, flowsOf, MovementLine, type OnRead, type Work } from './ImportParts'

/** How many are drawn at first: a year of a household has hundreds of names. */
const PAGE = 40

interface Place { category: string; subcategory: string }

const NOWHERE = { category_id: '', category: '', subcategory_id: '', subcategory: '' }

/** What is in the file, name by name, and what is left out of it. Nothing is
    written until the button at the end. */
export function ImportEntries({ work, onChange, onColumns, onRead, onDone }: {
  work: Work & { reading: Reading }
  onChange: (work: Work) => void
  onColumns: () => void
  onRead: OnRead
  onDone: () => void
}) {
  const replica = useReplica()
  const { users } = replica
  const { reading, ticks } = work
  const { root, errors, passes, saving, once } = useForm()
  // As the budget is now: another device may be importing the same file.
  const found = useMemo(
    () => findings(reading.items, replica, { gone: reading.gone, currency: getCurrency() }),
    [reading.items, reading.gone, replica],
  )
  const chosen = useCallback((item: Movement) => {
    const why = found.get(item.id)?.why
    return why !== 'imported' && why !== 'problem' && (ticks.get(item.id) ?? !why)
  }, [found, ticks])
  // A category can be renamed or deleted, and somebody can leave, while this is open.
  const groups = useMemo(() => {
    const here = (ids: string[]) => ids.filter((id) => replica.users.some((user) => user.id === id))
    return reading.groups.map((group): Group => ({
      ...group,
      ...(placeNow(group, replica) ?? NOWHERE),
      people: group.people && here(group.people).length ? here(group.people) : null,
    }))
  }, [reading.groups, replica])
  // One left out is listed below, and joins its name once it is ticked there.
  const shown = groups
    .map((group) => ({ group, items: group.items.filter((item) => !found.has(item.id) || chosen(item)) }))
    .filter(({ items }) => items.length > 0)
  const people = work.people.filter((id) => users.some((user) => user.id === id))

  const change = (next: Group[]) => onChange({ ...work, reading: { ...reading, groups: next } })
  const tick = (ids: string[], on: boolean) => {
    onChange({ ...work, ticks: new Map([...ticks, ...ids.map((id) => [id, on] as const)]) })
  }

  const ready = groups.filter((group) => group.category).flatMap((group) => group.items.filter(chosen))
  const waiting = shown.filter(({ group, items }) => !group.category && items.some(chosen)).length

  const submit = () => once(async () => {
    if (!passes([
      ['people', people.length > 0 || groups.every((group) => group.people?.length), t('add.error.people')],
    ])) return
    const done = await add(groups, chosen, people, replica, {
      file: work.file, day: todayIso(), table: work.table, layout: work.layout,
    })
    onDone()
    toast(t('import.done', { count: done.ids.length }), 'ok', done.ids.length ? {
      label: t('common.undo'),
      fn: async () => { toast(t('import.takenBack', { count: await takeBack(done) })) },
    } : undefined)
  })

  const section = (known: boolean, title: string, hint?: string) => (
    <Names
      title={title}
      hint={hint}
      shown={shown.filter(({ group }) => group.known === known)}
      chosen={chosen}
      onTick={tick}
      onChange={(id, patch) => change(reading.groups.map((one) => (one.id === id ? { ...one, ...patch } : one)))}
      onApart={(item) => change(setApart(reading.groups, item))}
    />
  )

  return (
    <div className="stack" ref={root}>
      <FileLine file={work.file} onRead={onRead}>
        <button type="button" className="link" onClick={onColumns}>{t('import.changeColumns')}</button>
      </FileLine>
      {users.length > 1 ? (
        <Panel bodyClassName="panel--pad">
          <PeopleField
            label={t('import.whose')}
            name="people"
            error={errors.people}
            hint={t('import.whoseHint')}
            value={people}
            onChange={(next) => onChange({ ...work, people: next })}
          />
        </Panel>
      ) : null}
      {section(false, t('import.toFile'), t('import.toFileHint'))}
      {section(true, t('import.recognised'))}
      <LeftOut items={reading.items} found={found} chosen={chosen} onTick={tick} />
      <div className="import-foot">
        <p aria-live="polite">
          {ready.length ? flowsOf(ready) : t('import.nothingYet')}
          {waiting ? <span className="quiet">{t('import.waiting', { count: waiting })}</span> : null}
        </p>
        <Button variant="primary" icon="check" loading={saving} disabled={!ready.length} onClick={submit}>
          {ready.length ? t('import.submit', { count: ready.length }) : t('import.button')}
        </Button>
      </div>
    </div>
  )
}

/* --- by name ---------------------------------------------------------------- */

interface NameProps {
  chosen: (item: Movement) => boolean
  onTick: (ids: string[], on: boolean) => void
  onChange: (id: string, patch: Partial<Group>) => void
  onApart: (itemId: string) => void
}

function Names({ title, hint, shown, ...rest }: NameProps & {
  title: string
  hint?: string
  shown: { group: Group; items: Movement[] }[]
}) {
  const [room, setRoom] = useState(PAGE)
  if (!shown.length) return null
  return (
    <Panel title={title} action={<span className="code">{shown.length}</span>}>
      {hint ? <p className="import-hint quiet">{hint}</p> : null}
      <ul>
        {shown.slice(0, room).map(({ group, items }) => (
          <NameRow key={group.id} group={group} items={items} {...rest} />
        ))}
      </ul>
      <More room={room} total={shown.length} onMore={() => setRoom(room + PAGE)} />
    </Panel>
  )
}

function More({ room, total, onMore }: { room: number; total: number; onMore: () => void }) {
  if (total <= room) return null
  return (
    <div className="more-mark">
      <button type="button" className="link" onClick={onMore}>
        {t('movements.showMore')} · {t('movements.shownOf', { shown: room, total })}
      </button>
    </div>
  )
}

function NameRow({ group, items, chosen, onTick, onChange, onApart }: NameProps & {
  group: Group
  items: Movement[]
}) {
  const { users, categories } = useReplica()
  const [open, setOpen] = useState(false)
  const inside = useId()
  const cents = items.filter(chosen).reduce((sum, item) => sum + item.cents, 0)
  const days = items.map((item) => item.day).sort()
  const name = group.name || t('import.noName')
  const set = (patch: Partial<Group>) => onChange(group.id, patch)
  const people = group.people ?? []
  return (
    <li className="import-name">
      <div className="import-name__head">
        <Glyph icon={categories.find((one) => one.name === group.category)?.icon} income={group.kind === 'income'} />
        <div className="import-name__what">
          <span className="import-name__name">{name}</span>
          <span className="import-name__note">
            {[
              days[0] === days.at(-1) ? formatDate(days[0])
                : t('import.between', { count: items.length, from: formatDate(days[0]), to: formatDate(days.at(-1)) }),
              group.kind === 'refund' && t('add.refund'),
              group.people && people.map((id) => users.find((user) => user.id === id)?.name).join(', '),
            ].filter(Boolean).join(' · ')}
          </span>
        </div>
        <span className="amount" data-income={group.kind === 'income' || undefined}>{signed(cents)}</span>
        <CategorySelect
          label={t('import.categoryOf', { name })}
          value={group}
          onChange={set}
        />
        <button
          type="button"
          className="icon-btn import-name__open"
          aria-expanded={open}
          aria-controls={inside}
          aria-label={t('import.detailsOf', { name })}
          title={t('import.detailsOf', { name })}
          onClick={() => setOpen(!open)}
        >
          <Icon name="chevron-down" />
        </button>
      </div>
      {open ? (
        <div className="import-name__more stack" id={inside}>
          <Field label={t('import.nameInLedger')}>
            {(control) => (
              <Input {...control} value={group.name} onChange={(event) => set({ name: event.target.value })} />
            )}
          </Field>
          {group.out ? null : (
            <Field label={t('add.direction')} hint={group.kind === 'refund' ? t('add.refund.hint') : undefined}>
              <Segmented
                options={[
                  { value: 'income', label: t('add.income'), icon: 'arrow-down' },
                  { value: 'refund', label: t('add.refund'), icon: 'refund' },
                ]}
                value={group.kind as 'income' | 'refund'}
                onChange={(kind) => set({ kind })}
              />
            </Field>
          )}
          {users.length > 1 ? (
            <PeopleField
              label={t('import.peopleOf')}
              name={`people-${group.id}`}
              hint={t('import.peopleOfHint')}
              value={people}
              // Nobody in particular is everybody the file is for.
              onChange={(next) => set({ people: next.length ? next : null })}
            />
          ) : null}
          <ul className="import-rows">
            {items.map((item) => (
              <TickRow key={item.id} item={item} on={chosen(item)} onTick={(on) => onTick([item.id], on)}>
                {items.length > 1 ? (
                  <button type="button" className="link" onClick={() => onApart(item.id)}>{t('import.apart')}</button>
                ) : null}
              </TickRow>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  )
}

/** Category and subcategory in one choice: there can be a hundred to make. */
function CategorySelect({ label, value, onChange }: {
  label: string
  value: Place
  onChange: (place: Place) => void
}) {
  const { categories } = useReplica()
  const places = categories.flatMap((one) => one.subcategories.map((subcategory) => (
    { category: one.name, subcategory })))
  const key = (place: Place) => (place.category ? `${place.category}\n${place.subcategory}` : '')
  return (
    <Select
      className="import-name__category"
      aria-label={label}
      value={key(value)}
      onChange={(event) => {
        const place = places.find((one) => key(one) === event.target.value)
        onChange(place ? filed('transactions', place, null, categories) as Place : NOWHERE)
      }}
    >
      <option value="">{t('import.noCategory')}</option>
      {places.map((place) => (
        <option key={key(place)} value={key(place)}>{`${place.category} · ${place.subcategory}`}</option>
      ))}
    </Select>
  )
}

function TickRow({ item, on, onTick, note, children }: {
  item: Movement
  on: boolean
  /** Left out where it cannot be imported at all. */
  onTick?: (on: boolean) => void
  note?: string
  children?: ReactNode
}) {
  const line = (
    <>
      <MovementLine item={item} />
      {note ? <span className="import-row__note">{note}</span> : null}
    </>
  )
  return (
    <li className="import-row">
      {onTick ? (
        <label className="import-row__tick">
          <input type="checkbox" checked={on} onChange={(event) => onTick(event.target.checked)} />
          <span className="import-row__line">{line}</span>
        </label>
      ) : <span className="import-row__line import-row__line--only">{line}</span>}
      {children}
    </li>
  )
}

/* --- left out ----------------------------------------------------------------- */

function reasonOf(item: Movement, { why, table, row }: Finding, replica: Replica): string {
  switch (why) {
    case 'similar': return t('import.looksLike', { entry: describe({ table, row } as Entry, replica) })
    case 'deleted': return t('import.wasDeleted')
    case 'currency': return t('import.otherCurrency', { code: item.currency, own: getCurrency() })
    default: return t(`import.problem.${item.problem}`)
  }
}

function LeftOut({ items, found, chosen, onTick }: {
  items: Movement[]
  found: Map<string, Finding>
  chosen: (item: Movement) => boolean
  onTick: (ids: string[], on: boolean) => void
}) {
  const replica = useReplica()
  const [room, setRoom] = useState(PAGE)
  const out = items.filter((item) => found.has(item.id))
  const listed = out.filter((item) => found.get(item.id)!.why !== 'imported')
  const open = listed.filter((item) => !item.problem)
  if (!out.length) return null
  const all = open.every(chosen)
  return (
    <Panel
      title={t('import.leftOut')}
      action={open.length > 1 ? (
        <button type="button" className="link" onClick={() => onTick(open.map((item) => item.id), !all)}>
          {t(all ? 'import.untickAll' : 'import.tickAll')}
        </button>
      ) : undefined}
    >
      {out.length > listed.length ? (
        <p className="import-hint">{t('import.already', { count: out.length - listed.length })}</p>
      ) : null}
      {open.length ? <p className="import-hint quiet">{t('import.leftOutHint')}</p> : null}
      {listed.length ? (
        <ul className="import-rows">
          {listed.slice(0, room).map((item) => (
            <TickRow
              key={item.id}
              item={item}
              on={chosen(item)}
              onTick={item.problem ? undefined : (on) => onTick([item.id], on)}
              note={reasonOf(item, found.get(item.id)!, replica)}
            />
          ))}
        </ul>
      ) : null}
      <More room={room} total={listed.length} onMore={() => setRoom(room + PAGE)} />
    </Panel>
  )
}
