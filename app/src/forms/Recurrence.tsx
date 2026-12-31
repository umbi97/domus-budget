import { useState } from 'react'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { kindOf, sizeOf } from '../core/kinds.js'
import {
  frequencyLabel, lastOccurrence, materializeDue, needsRenewalReview, nextOccurrence,
} from '../core/recurring.js'
import { RENEWAL_ADVANCE_DAYS } from '../core/renewals.js'
import { occurrenceShares } from '../core/split.js'
import { addMonths, formatDate, formatMoney, todayIso } from '../core/util.js'
import { Button, Dialog, Field } from '../components/ui'
import { nameIn, recurrenceType } from '../lib/labels'
import { put, refresh, useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { Recurrence } from '../state/types'
import { AmountInput, DateInput, Pick } from './fields'
import { useForm } from './useForm'

/** Its end is due within the time the notice gives. */
export const isExpiring = (rec: Recurrence): boolean => (
  needsRenewalReview(rec, todayIso(), RENEWAL_ADVANCE_DAYS))

export function RecurrenceSheet({ rec, onClose, onSaved }: {
  rec: Recurrence
  onClose: () => void
  onSaved?: () => void
}) {
  const { users } = useReplica()
  const [amount, setAmount] = useState(formatAmountInput(sizeOf(rec.template)))
  const [end, setEnd] = useState(rec.end_date ?? '')
  const { root, errors, passes, saving, once, changed } = useForm({ amount, end })

  // Only the amount can be changed here, and the parts go with it.
  const typed = parseAmount(amount)
  const parts = rec.template.split && typed && occurrenceShares(
    { ...rec.template, amount_cents: typed },
    new Set(users.map((user) => user.id)),
  )?.map((share) => `${nameIn(users, share.user_id)} ${formatMoney(share.share_cents)}`).join(', ')

  const today = todayIso()
  const expiring = isExpiring(rec)
  const last = lastOccurrence(rec) as string | null
  // At the end of its run there is nothing left to pause: the choice is between
  // extending it and closing it.
  const atEnd = !!rec.active && (expiring || !nextOccurrence(rec, today))

  const finish = async (changed: Recurrence, message: string) => {
    await put('recurrences', changed)
    await materializeDue()
    await refresh()
    toast(message)
    onSaved?.()
    onClose()
  }

  const submit = () => once(async () => {
    const cents = parseAmount(amount)
    if (!passes([
      ['amount', cents !== null && cents > 0, t('recurrence.amountPositive')],
      ['end', !end || end >= rec.start_date, t('recurrence.endAfterStart')],
    ])) return
    // A refund is typed as any amount is, and goes on being one.
    const amount_cents = kindOf(rec.template) === 'refund' ? -cents! : cents!
    await finish({
      ...rec, end_date: end || null, template: { ...rec.template, amount_cents },
    }, t('recurrence.updated'))
  })

  const toggle = () => once(() => finish({
    ...rec,
    active: rec.active ? 0 : 1,
    // It starts again from today on every device: the time it was paused is
    // never filled in afterwards.
    resume_date: rec.active ? rec.resume_date : today,
  }, t(!rec.active ? 'recurrence.resumed' : atEnd ? 'recurrence.closed' : 'recurrence.suspended')))

  const remove = () => once(() => finish({ ...rec, deleted: 1 }, t('recurrence.deleted')))

  const extendBy = (months: number) => setEnd(addMonths(end || rec.end_date || today, months))

  return (
    <Dialog
      title={t('recurrence.sheetTitle')}
      onClose={onClose}
      changed={changed}
      footer={(
        <>
          <Button onClick={toggle} disabled={saving}>
            {t(!rec.active ? 'recurrence.resume' : atEnd ? 'recurrence.close' : 'recurrence.suspend')}
          </Button>
          <Button variant="primary" icon="check" loading={saving} onClick={submit}>
            {t('common.save')}
          </Button>
        </>
      )}
    >
      <div className="form" ref={root}>
        {expiring ? (
          <p className="notice">
            {last
              ? t('recurrence.expiringWithDate', { date: formatDate(last) })
              : t('recurrence.expiringNoDate')}
          </p>
        ) : null}
        <p className="prose quiet">
          {t('recurrence.summary', {
            type: recurrenceType(rec),
            frequency: frequencyLabel(rec.frequency),
            date: formatDate(rec.start_date),
          })}
        </p>
        <Field
          label={t('recurrence.amountLabel')}
          name="amount"
          error={errors.amount}
          hint={parts ? t('recurrence.parts', { parts }) : undefined}
        >
          {(control) => <AmountInput control={control} value={amount} onChange={setAmount} />}
        </Field>
        <Field label={t('recurrence.endLabel')} name="end" error={errors.end} hint={t('recurrence.endHint')}>
          {(control) => (
            <>
              <DateInput control={control} value={end} onChange={setEnd} />
              {/* Renewing is the usual answer, and should not take a calendar. */}
              <div className="picks form__under">
                <Pick on={false} onClick={() => extendBy(6)}>
                  {t('recurrence.extendMonths', { count: 6 })}
                </Pick>
                <Pick on={false} onClick={() => extendBy(12)}>{t('recurrence.extendYear')}</Pick>
                <Pick on={!end} onClick={() => setEnd('')}>{t('recurrence.noEnd')}</Pick>
              </div>
            </>
          )}
        </Field>
        <div className="form__danger">
          <Button variant="danger" size="sm" icon="trash" disabled={saving} onClick={remove}>
            {t('recurrence.delete')}
          </Button>
          <p className="field-hint">{t('recurrence.deleteNote')}</p>
        </div>
      </div>
    </Dialog>
  )
}
