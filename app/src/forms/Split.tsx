import { useId } from 'react'
import { t } from '../core/i18n.js'
import {
  divide, formatPartInput, formatPercentInput, saidAs, splitBy, type How, type Problem, type Split,
} from '../core/split.js'
import { formatMoney, formatPercent } from '../core/util.js'
import { Field, Input, MemberMark, Segmented } from '../components/ui'
import { nameIn } from '../lib/labels'
import { useReplica } from '../state/replica'
import type { Replica } from '../state/types'

/** What is wrong with the parts as they are typed, or '' when nothing is. */
export function whatIsWrong(problem: Problem | null, how: How, users: Replica['users']): string {
  if (!problem) return ''
  if ('user_id' in problem) {
    return t(`split.${problem.why}`, { name: nameIn(users, problem.user_id) ?? '?' })
  }
  return t(`split.${problem.why}`, {
    by: how === 'percent' ? `${formatPercentInput(problem.by)}%` : formatMoney(problem.by),
  })
}

/** Equal parts, or said in money or as percentages. It goes under the people,
    who are what it is about. */
export function SplitChoice({ people, cents, value, onChange }: {
  people: string[]
  cents: number | null
  value: Split
  onChange: (split: Split) => void
}) {
  return (
    <div className="form__under">
      <Segmented
        label={t('split.label')}
        options={[
          { value: 'equal', label: t('split.equal') },
          { value: 'amounts', label: t('split.amounts') },
          { value: 'percent', label: t('split.percent') },
        ]}
        value={value.how}
        onChange={(how: How) => { if (how !== value.how) onChange(saidAs(value, how, people, cents)) }}
        wrap
      />
    </div>
  )
}

/** One field for each person, already holding a part: whoever is not typed over
    goes on sharing what the others leave. */
export function PartsField({ people, cents, value, onChange, failed }: {
  people: string[]
  cents: number | null
  value: Split
  onChange: (split: Split) => void
  /** The form was sent with parts that do not add up. */
  failed: boolean
}) {
  const { users } = useReplica()
  const id = useId()
  const { how, typed } = value
  const { parts, units, problem } = divide(value, people, cents)
  const wrong = whatIsWrong(problem, how, users)
  const paid = new Map(parts && cents
    ? splitBy(cents, parts).map((share) => [share.user_id, share.share_cents]) : [])

  const type = (user: string, text: string) => (
    onChange({ ...value, typed: { ...typed, [user]: text } }))
  // Left empty, it is one of those that share what is left again.
  const leave = (user: string) => {
    if (typed[user] === undefined || typed[user].trim()) return
    const { [user]: _, ...others } = typed
    onChange({ ...value, typed: others })
  }

  return (
    <Field label={t(`split.${how}.label`)} name="split" error={failed ? wrong : undefined}>
      <div className="parts">
        {people.map((user) => {
          const unit = units.get(user)
          const shown = unit === undefined ? '' : formatPartInput(how, unit)
          const share = paid.get(user)
          return (
            <div className="part" key={user}>
              <label className="part__who" htmlFor={`${id}-${user}`}>
                <MemberMark id={user} />
                <span className="part__name">{nameIn(users, user) ?? '?'}</span>
              </label>
              <span className="part__field" data-unit={how === 'percent' ? '%' : undefined}>
                <Input
                  id={`${id}-${user}`}
                  inputMode="decimal"
                  value={typed[user] ?? shown}
                  placeholder={shown}
                  data-rest={typed[user] === undefined || undefined}
                  aria-describedby={`${id}-note`}
                  onChange={(event) => type(user, event.target.value)}
                  // Nobody typed what is there: it is to be replaced, not added to.
                  onFocus={(event) => { if (typed[user] === undefined) event.target.select() }}
                  onBlur={() => leave(user)}
                />
              </span>
              <span className="part__other">
                {share === undefined || !cents
                  ? null : how === 'percent' ? formatMoney(share) : formatPercent(share / cents)}
              </span>
            </div>
          )
        })}
      </div>
      <p className="field-hint" id={`${id}-note`} aria-live="polite" hidden={failed && !!wrong}>
        {wrong || t('split.hint')}
      </p>
    </Field>
  )
}
