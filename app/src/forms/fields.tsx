import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { filed, placer } from '../core/categories.js'
import { choicesIncluding } from '../core/taxonomy.js'
import { evaluateAmount, parseAmount } from '../core/formula.js'
import { decimalSeparator, t } from '../core/i18n.js'
import { addDays, formatMoney, splitEqually, todayIso } from '../core/util.js'
import { Icon } from '../components/Icon'
import { Field, Glyph, Input, MemberMark, type ControlProps } from '../components/ui'
import { useReplica } from '../state/replica'
import type { Share } from '../state/types'

/* --- amount ---------------------------------------------------------------
   Typed as a figure or as a sum. What it comes to is printed underneath while
   it is being typed, because that is what will be saved.
   -------------------------------------------------------------------------- */

const OPERATORS: [string, string][] = [['+', '+'], ['−', '-'], ['×', '*'], ['÷', '/']]
const IS_SUM = /[+\-*/×÷()]/

export function amountNote(text: string): { note: string; wrong: boolean } {
  const cents = parseAmount(text)
  if (cents === null) {
    if (!text.trim()) return { note: '', wrong: false }
    const reason = evaluateAmount(text) === null ? 'common.invalidFormula' : 'common.amountTooLarge'
    return { note: t(reason), wrong: true }
  }
  return { note: IS_SUM.test(text.replace(/^-/, '')) ? `= ${formatMoney(cents)}` : '', wrong: false }
}

export function AmountInput({ control, value, onChange, placeholder }: {
  control: ControlProps
  value: string
  onChange: (text: string) => void
  placeholder?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const { note, wrong } = amountNote(value)
  return (
    <>
      <div className="amount-input">
        <Input
          {...control}
          ref={input}
          inputMode="decimal"
          value={value}
          placeholder={placeholder ?? t('common.amountPlaceholder', { sep: decimalSeparator })}
          onChange={(event) => onChange(event.target.value)}
        />
        {/* A phone's number keyboard has no signs on it. */}
        <span className="amount-input__signs">
          {OPERATORS.map(([sign, typed]) => (
            <button
              key={sign}
              type="button"
              tabIndex={-1}
              onPointerDown={(event) => {
                event.preventDefault()
                onChange(value + typed)
                input.current?.focus()
              }}
            >
              {sign}
            </button>
          ))}
        </span>
      </div>
      <p className="amount-note code" data-wrong={wrong || undefined} aria-live="polite">{note}</p>
    </>
  )
}

/* --- text with suggestions ------------------------------------------------ */

export function Suggested({ control, value, onChange, onCommit, suggest, placeholder }: {
  control: ControlProps
  value: string
  onChange: (text: string) => void
  /** Chosen from the list, or typed and left: never on every keystroke. */
  onCommit?: (text: string) => void
  suggest: (query: string) => Promise<string[]>
  placeholder?: string
}) {
  const listId = useId()
  const [items, setItems] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLUListElement>(null)
  const asked = useRef(0)
  const committed = useRef(value)

  const commit = (text: string) => {
    committed.current = text
    onCommit?.(text)
  }
  const look = async (query: string) => {
    asked.current += 1
    const turn = asked.current
    const found = await suggest(query)
    if (turn !== asked.current) return
    // The one already written in full is not a suggestion.
    const useful = found.filter((text) => text !== query)
    setItems(useful)
    setActive(-1)
    setOpen(useful.length > 0)
  }
  const close = () => {
    asked.current += 1
    setOpen(false)
    setActive(-1)
  }
  const pick = (text: string) => {
    onChange(text)
    commit(text)
    close()
  }

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <div className="suggest">
      <Input
        {...control}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        placeholder={placeholder}
        onFocus={() => look(value)}
        onBlur={() => {
          close()
          if (value !== committed.current) commit(value)
        }}
        onChange={(event) => {
          onChange(event.target.value)
          look(event.target.value)
        }}
        onKeyDown={(event) => {
          if (!open) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setActive(event.key === 'ArrowDown'
              ? Math.min(active + 1, items.length - 1)
              : Math.max(active - 1, 0))
          } else if (event.key === 'Enter' && active >= 0) {
            event.preventDefault()
            pick(items[active])
          } else if (event.key === 'Escape') {
            // Closes the list, and not the sheet the field is in.
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
      />
      {open ? (
        <ul className="suggest__list" id={listId} role="listbox" ref={list}>
          {items.map((text, index) => (
            <li
              key={text}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className="suggest__item"
              data-active={index === active || undefined}
              onPointerDown={(event) => {
                event.preventDefault() // the field keeps the focus
                pick(text)
              }}
            >
              {text}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/* --- date ----------------------------------------------------------------- */

export function DateInput({ control, value, onChange, quick }: {
  control: ControlProps
  value: string
  onChange: (iso: string) => void
  /** Today and yesterday, one tap away: nearly every entry is one of them. */
  quick?: boolean
}) {
  const today = todayIso()
  const days: [string, string][] = [
    [t('common.today'), today],
    [t('common.yesterday'), addDays(today, -1)],
  ]
  return (
    <div className="date-input">
      <Input {...control} type="date" value={value} onChange={(event) => onChange(event.target.value)} />
      {quick ? days.map(([label, day]) => (
        <Pick key={label} on={value === day} onClick={() => onChange(day)}>{label}</Pick>
      )) : null}
    </div>
  )
}

/* --- things to pick ------------------------------------------------------- */

export function Pick({ on, onClick, children }: {
  on: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className="pick" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
}

interface Names {
  category: string
  subcategory: string
  category_id?: string
  subcategory_id?: string
}

/** The category chosen in a form, and how to choose another. It is kept by id: a
    form can be open while somebody renames a category on another device, and what
    was chosen is still that one. */
export function useFiling(saved?: Names | null): [Names, (category: string, subcategory: string) => void] {
  const { categories } = useReplica()
  const [labels, setLabels] = useState<Names>(saved ?? { category: '', subcategory: '' })
  const placed = placer(categories)(labels) as Names
  return [
    // Of an entry being corrected, only where it is filed.
    {
      category: placed.category,
      subcategory: placed.subcategory,
      category_id: placed.category_id,
      subcategory_id: placed.subcategory_id,
    },
    (category, subcategory) => setLabels(filed('transactions', { category, subcategory }, null, categories) as Names),
  ]
}

/** Category, and subcategory once there is one. What the entry was saved with
    is offered even when the list no longer has it: somebody may have renamed it
    on another device, and the entry still has to open and be corrected. */
export function CategoryFields({ category, subcategory, saved: before, errors, hint, onChange }: {
  category: string
  subcategory: string
  saved?: Names | null
  errors: Record<string, string>
  hint?: string
  onChange: (category: string, subcategory: string) => void
}) {
  const { categories } = useReplica()
  const row = categories.find((one) => one.name === category)
  const saved = before && (placer(categories)(before) as Names)
  type Choice = { name: string; missing: boolean }
  const offer = choicesIncluding as (names: string[], current?: string) => Choice[]
  const label = (choice: Choice) => (
    choice.missing ? t('add.noLongerListed', { name: choice.name }) : choice.name)
  return (
    <>
      <Field label={t('add.category')} name="category" error={errors.category} hint={hint}>
        <div className="cat-grid">
          {offer(categories.map((one) => one.name), saved?.category).map((choice) => (
            <button
              key={choice.name}
              type="button"
              className="cat-btn"
              aria-pressed={choice.name === category}
              onClick={() => { if (choice.name !== category) onChange(choice.name, '') }}
            >
              <Glyph icon={categories.find((one) => one.name === choice.name)?.icon} />
              {label(choice)}
            </button>
          ))}
        </div>
      </Field>
      {category ? (
        <Field label={t('add.subcategory')} name="subcategory" error={errors.subcategory}>
          <div className="picks">
            {offer(
              row?.subcategories ?? [],
              saved?.category === category ? saved.subcategory : undefined,
            ).map((choice) => (
              <Pick
                key={choice.name}
                on={choice.name === subcategory}
                onClick={() => onChange(category, choice.name)}
              >
                {label(choice)}
              </Pick>
            ))}
          </div>
        </Field>
      ) : null}
    </>
  )
}

/** Whose it is. With `cents`, divided equally, each part is printed beside the
    name. */
export function PeopleField({
  label, name, error, hint, value, onChange, single, household, cents, children,
}: {
  label: string
  name: string
  error?: string
  hint?: string
  value: string[]
  onChange: (ids: string[]) => void
  single?: boolean
  /** Offers the household as a whole, stored as ''. */
  household?: string
  cents?: number | null
  /** What more there is to say about the people chosen. */
  children?: ReactNode
}) {
  const { users } = useReplica()
  const place = (id: string) => users.findIndex((user) => user.id === id)
  const parts = new Map(!single && value.length > 1 && cents
    ? (splitEqually(cents, value) as Share[]).map((share) => [share.user_id, share.share_cents])
    : [])
  const toggle = (id: string) => {
    if (single) return onChange([id])
    if (value.includes(id)) return onChange(value.filter((one) => one !== id))
    // In the order of the list, whatever the order they were tapped in: the odd
    // cent falls to the first.
    onChange([...value, id].sort((a, b) => place(a) - place(b)))
  }
  return (
    <Field label={label} name={name} error={error} hint={hint}>
      <div className="split-grid">
        {household ? (
          <button
            type="button"
            className="split-btn"
            aria-pressed={value.includes('')}
            onClick={() => onChange([''])}
          >
            <span className="mark" data-screen="open" aria-hidden><Icon name="house" size={13} /></span>
            <span className="split-btn__name">{household}</span>
          </button>
        ) : null}
        {users.map((user) => (
          <button
            key={user.id}
            type="button"
            className="split-btn"
            aria-pressed={value.includes(user.id)}
            onClick={() => toggle(user.id)}
          >
            <MemberMark id={user.id} />
            <span className="split-btn__name">{user.name}</span>
            {parts.has(user.id)
              ? <span className="split-btn__share">{formatMoney(parts.get(user.id)!)}</span>
              : null}
          </button>
        ))}
      </div>
      {children}
    </Field>
  )
}
