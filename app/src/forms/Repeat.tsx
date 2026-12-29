import { t } from '../core/i18n.js'
import { frequencyLabel, materializeDue } from '../core/recurring.js'
import { Field, Select } from '../components/ui'
import { refresh, save } from '../state/replica'
import type { Frequency, LedgerType, Recurrence } from '../state/types'
import { DateInput } from './fields'

export interface Repeat {
  frequency: Frequency | 'none'
  /** '' = for as long as nobody stops it. */
  end: string
}

export const ONCE: Repeat = { frequency: 'none', end: '' }

export const endsAfter = (repeat: Repeat, start: string) => (
  repeat.frequency === 'none' || !repeat.end || repeat.end >= start)

const FREQUENCIES: Repeat['frequency'][] = ['none', 'weekly', 'monthly', 'annual']

/** Offered on new entries only: editing one of a repetition says nothing about
    the next ones. */
export function RepeatFields({ value, onChange, error }: {
  value: Repeat
  onChange: (repeat: Repeat) => void
  error?: string
}) {
  return (
    <>
      <Field label={t('add.repeat')}>
        {(control) => (
          <Select
            {...control}
            value={value.frequency}
            onChange={(event) => (
              onChange({ ...value, frequency: event.target.value as Repeat['frequency'] }))}
          >
            {FREQUENCIES.map((frequency) => (
              <option key={frequency} value={frequency}>
                {frequency === 'none' ? t('add.repeat.none') : frequencyLabel(frequency)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {value.frequency === 'none' ? null : (
        <Field label={t('add.repeat.endLabel')} name="end" error={error} hint={t('add.repeat.endHint')}>
          {(control) => (
            <DateInput control={control} value={value.end} onChange={(end) => onChange({ ...value, end })} />
          )}
        </Field>
      )}
    </>
  )
}

/** Records the repetition, and at once every occurrence due so far: one that
    started last year arrives complete. */
export async function startRepeating(
  record_type: LedgerType,
  repeat: Repeat,
  start_date: string,
  template: Recurrence['template'],
) {
  await save('recurrences', {
    record_type,
    frequency: repeat.frequency as Frequency,
    start_date,
    end_date: repeat.end || null,
    resume_date: null,
    active: 1,
    template,
  })
  await materializeDue()
  await refresh()
}
