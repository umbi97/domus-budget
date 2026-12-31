import { useId, useMemo, useState } from 'react'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { changed, EVERYTHING, monthOf, targetsIn, usual } from '../core/targets.js'
import { formatMoney, formatMonth, todayIso } from '../core/util.js'
import { Icon, type IconName } from '../components/Icon'
import { Button, Dialog, Glyph, Input } from '../components/ui'
import { nameIn } from '../lib/labels'
import { useReplica } from '../state/replica'
import { saveTargets } from '../state/targets'
import { toast } from '../state/toast'
import type { Flow } from '../state/types'
import { useForm } from './useForm'

/** All the targets of the household, or of one person, from this month on. What
    is spent as a rule stands beside each: a target set without knowing that is a
    guess. */
export function TargetsSheet({ person, flows, onClose }: {
  /** '' = the household. */
  person: string
  /** Theirs: their share of each expense. */
  flows: Flow[]
  onClose: () => void
}) {
  const { targets, categories, users } = useReplica()
  // As it was opened, whatever arrives or strikes midnight in the meantime: what
  // is written is the difference from this.
  const [month] = useState(() => monthOf(todayIso()))
  const [was] = useState(() => targetsIn(targets, person, month))
  const [typed, setTyped] = useState(() => (
    new Map([...was].map(([id, cents]) => [id, formatAmountInput(cents)]))))
  const { root, errors, passes, saving, once, changed: edited } = useForm(
    [...typed].filter(([, text]) => text.trim()))
  const { months, cents: usually } = useMemo(() => usual(flows, month), [flows, month])

  const listed = categories.filter((one) => one.id)
  const now = new Map([...typed].filter(([, text]) => text.trim())
    .map(([id, text]) => [id, parseAmount(text)]))
  const fine = (id: string) => !now.has(id) || (now.get(id) ?? 0) > 0
  const sum = listed.reduce((total, one) => total + (now.get(one.id!) ?? 0), 0)

  const submit = () => once(async () => {
    // From the top down: the first that is wrong is where the reader is taken.
    if (!passes([EVERYTHING, ...listed.map((one) => one.id!)].map((id) => (
      [fieldOf(id), fine(id), t('targets.invalid')]
    )))) return
    const rows = changed(was, now as Map<string, number>, person, month)
    if (rows.length) {
      await saveTargets(rows)
      toast(t('targets.saved'))
    }
    onClose()
  })

  const row = (id: string, name: string, icon: { icon?: string; name?: IconName }) => (
    <TargetField
      key={id}
      id={id}
      name={name}
      glyph={<Glyph {...icon} />}
      value={typed.get(id) ?? ''}
      usually={usually.get(id) ?? 0}
      error={errors[fieldOf(id)]}
      onChange={(text) => setTyped(new Map(typed).set(id, text))}
    />
  )
  const name = nameIn(users, person)
  return (
    <Dialog
      title={name ? t('targets.titleOf', { name }) : t('targets.title')}
      onClose={onClose}
      changed={edited}
    >
      <div className="form" ref={root}>
        <p className="quiet">
          {[
            name && t('targets.shareOnly', { name }),
            t('targets.from', { month: formatMonth(month) }),
            months > 0 && t('targets.usualMeans', { count: months }),
          ].filter(Boolean).join(' ')}
        </p>
        <div className="goals">
          {row(EVERYTHING, t('targets.everything'), { name: 'wallet' })}
          {sum > 0 ? (
            <p className="field-hint" aria-live="polite">{t('targets.sum', { amount: formatMoney(sum) })}</p>
          ) : null}
        </div>
        <div className="goals" role="group" aria-label={t('targets.byCategory')}>
          {listed.map((one) => row(one.id!, one.name, { icon: one.icon }))}
        </div>
        <div className="form__foot">
          <Button variant="primary" icon="check" loading={saving} onClick={submit}>{t('targets.save')}</Button>
        </div>
      </div>
    </Dialog>
  )
}

const fieldOf = (id: string) => id || 'everything'

function TargetField({ id, name, glyph, value, usually, error, onChange }: {
  id: string
  name: string
  glyph: React.ReactNode
  value: string
  usually: number
  error?: string
  onChange: (text: string) => void
}) {
  const field = useId()
  const errorId = `${field}-error`
  return (
    <div className="goal" data-field={fieldOf(id)}>
      <label className="goal__what" htmlFor={field}>
        {glyph}
        <span className="goal__name">
          {name}
          {usually > 0 ? (
            <span className="goal__usual">{t('targets.usual', { amount: formatMoney(usually) })}</span>
          ) : null}
        </span>
      </label>
      <span className="part__field">
        <Input
          id={field}
          inputMode="decimal"
          value={value}
          placeholder={t('targets.noTarget')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
      {error ? (
        <p className="field-error" id={errorId}>
          <Icon name="alert" size={14} />
          {error}
        </p>
      ) : null}
    </div>
  )
}
