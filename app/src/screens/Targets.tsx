import { useEffect, useState } from 'react'
import { t } from '../core/i18n.js'
import {
  daysOf, EVERYTHING, monthOf, standing, stepMonth, targetsIn, type Standing,
} from '../core/targets.js'
import { daysInMonth, formatMoney, formatMonth, formatPercent, todayIso } from '../core/util.js'
import { Icon } from '../components/Icon'
import { Button, Glyph, IconButton, Panel } from '../components/ui'
import { TargetsSheet } from '../forms/Targets'
import { nameIn } from '../lib/labels'
import { useCanEdit } from '../state/budget'
import { useReplica } from '../state/replica'
import type { Flow } from '../state/types'
import { openLedger } from './Ledger'

/** The month looked at; null is the one we are in, also after it has changed. */
const kept = { month: null as string | null }

/** What was meant to be spent in a month, and what was. By the month, whatever
    period the rest of the screen is about, because that is what a target is for;
    and for whoever the screen is about. */
export function Targets({ person, flows }: { person: string; flows: Flow[] }) {
  const { targets, categories, users } = useReplica()
  const editable = useCanEdit()
  const [chosen, setChosen] = useState(kept.month)
  const [setting, setSetting] = useState(false)
  useEffect(() => { kept.month = chosen })

  const today = todayIso()
  const current = monthOf(today)
  const month = chosen ?? current
  const look = (next: string) => setChosen(next === current ? null : next)

  const theirs = targets.filter((row) => row.user_id === person)
  // Before the first there is nothing to see.
  const first = theirs.reduce((least, row) => (row.month < least ? row.month : least), current)
  const all = standing(targetsIn(theirs, person, month), flows, categories, month)

  // Somebody who can only look is not told what could be set.
  if (!theirs.length && !editable) return null
  const name = nameIn(users, person)
  return (
    <Panel
      title={t('targets.title')}
      action={editable && theirs.length ? (
        <button type="button" className="link" onClick={() => setSetting(true)}>{t('targets.change')}</button>
      ) : undefined}
    >
      {theirs.length ? (
        <>
          <div className="month">
            <IconButton
              icon="chevron-left"
              label={t('targets.monthBefore')}
              disabled={month <= first}
              onClick={() => look(stepMonth(month, -1))}
            />
            <IconButton
              icon="chevron-right"
              label={t('targets.monthAfter')}
              disabled={month >= current}
              onClick={() => look(stepMonth(month, 1))}
            />
            <span className="month__name" aria-live="polite">{formatMonth(month)}</span>
            {month === current ? (
              <span className="month__left">{t('targets.daysLeft', { count: daysLeft(today) })}</span>
            ) : null}
          </div>
          {all.length ? (
            <ul className="ranked targets">
              {all.map((one) => (
                <li key={one.category_id} data-all={one.category_id === EVERYTHING || undefined}>
                  <TargetRow
                    one={one}
                    category={categories.find((category) => category.id === one.category_id)}
                    onOpen={(category) => openLedger('transaction', {
                      ...daysOf(month),
                      direction: 'expense',
                      ...(category ? { category } : {}),
                      ...(person ? { person } : {}),
                    })}
                  />
                </li>
              ))}
            </ul>
          ) : <p className="targets__none quiet">{t('targets.none')}</p>}
        </>
      ) : (
        <div className="targets__invite">
          <p className="prose">{name ? t('targets.inviteFor', { name }) : t('targets.invite')}</p>
          <Button icon="plus" onClick={() => setSetting(true)}>{t('targets.set')}</Button>
        </div>
      )}
      {setting ? (
        <TargetsSheet
          person={person}
          flows={flows}
          onClose={() => {
            // Where what was just set can be seen.
            setChosen(null)
            setSetting(false)
          }}
        />
      ) : null}
    </Panel>
  )
}

/** With today, which is not over. */
const daysLeft = (today: string) => {
  const [year, month, day] = today.split('-').map(Number)
  return daysInMonth(year, month) - day + 1
}

/** Over the target is written in ink like everything else that was spent: what it
    is worth doing about it is for the household to say. The bar shows it in its
    own way, with the target as a gap in it. */
function TargetRow({ one, category, onOpen }: {
  one: Standing
  category?: { name: string; icon: string }
  onOpen: (category?: string) => void
}) {
  const over = one.mark !== null
  return (
    <button type="button" className="ranked__row" onClick={() => onOpen(category?.name)}>
      {category ? <Glyph icon={category.icon} /> : <Glyph name="wallet" />}
      <span className="ranked__body">
        <span className="ranked__top">
          <span className="ranked__name">{category?.name ?? t('targets.everything')}</span>
          <span className="ranked__value">
            {t('targets.spentOf', { spent: formatMoney(one.spent), target: formatMoney(one.target) })}
          </span>
        </span>
        <span className="ranked__track" data-over={over || undefined} aria-hidden>
          <span className="ranked__fill" style={{ width: `${(one.mark ?? one.filled) * 100}%` }} />
          {over ? <span className="targets__over" /> : null}
        </span>
        <span className="ranked__meta">
          <span className="targets__left" data-over={over || undefined}>
            {over
              ? t('targets.over', { amount: formatMoney(-one.left) })
              : t('targets.left', { amount: formatMoney(one.left) })}
          </span>
          <span>{formatPercent(one.part)}</span>
        </span>
      </span>
      <Icon name="chevron-right" size={14} />
    </button>
  )
}
