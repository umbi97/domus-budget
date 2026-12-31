import { useState } from 'react'
import { contractNotesForUser, contractorsForUser } from '../core/data.js'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { formatMoney, todayIso } from '../core/util.js'
import { Button, Field } from '../components/ui'
import { save, useReplica } from '../state/replica'
import type { Contract } from '../state/types'
import { AmountInput, DateInput, PeopleField, Suggested } from './fields'
import { endsAfter, ONCE, RepeatFields, startRepeating, type Repeat } from './Repeat'
import type { FormProps } from './types'
import { useForm } from './useForm'

export function ContractForm({ existing, cents: typed, onSaved, aside, draft, onDraft }: FormProps<Contract>) {
  const { users } = useReplica()

  const [person, setPerson] = useState<string>(existing?.user_id ?? draft?.person ?? users[0]?.id ?? '')
  const [paidOn, setPaidOn] = useState(existing?.payment_date ?? draft?.paidOn ?? todayIso())
  const [amount, setAmount] = useState(existing ? formatAmountInput(existing.amount_cents) : '')
  const [contractor, setContractor] = useState(existing?.contractor ?? draft?.contractor ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? draft?.notes ?? '')
  const [repeat, setRepeat] = useState<Repeat>(draft?.repeat ?? ONCE)
  const { root, errors, passes, saving, once, writing } = useForm(
    { person, paidOn, amount, contractor, notes, repeat }, onDraft)

  const cents = typed === undefined ? parseAmount(amount) : typed

  const submit = () => once(async () => {
    if (!passes([
      ['amount', cents !== null && cents > 0, t('add.error.amount')],
      ['person', !!person, t('add.invoice.errorPerson')],
      ['paidOn', !!paidOn, t('add.invoice.errorPaymentDate')],
      ['end', endsAfter(repeat, paidOn), t('add.error.endAfterPayment')],
    ])) return
    const values = {
      user_id: person,
      amount_cents: cents!,
      contractor: contractor.trim(),
      notes: notes.trim(),
    }
    if (repeat.frequency !== 'none') {
      await writing(() => startRepeating('contract', repeat, paidOn, values))
      return onSaved(t('add.recurrenceCreated'))
    }
    await writing(() => save('contracts', { ...values, payment_date: paidOn }, existing))
    onSaved(existing ? t('movements.saved') : t('add.savedAmount', { amount: formatMoney(cents) }))
  })

  return (
    <div className="form" ref={root}>
      {typed === undefined ? (
        <Field label={t('add.amount')} name="amount" error={errors.amount}>
          {(control) => <AmountInput control={control} value={amount} onChange={setAmount} />}
        </Field>
      ) : null}
      <PeopleField
        label={t('add.person')}
        name="person"
        error={errors.person}
        single
        value={person ? [person] : []}
        onChange={([id]) => setPerson(id)}
      />
      <Field label={t('add.contract.contractor')}>
        {(control) => (
          <Suggested
            control={control}
            value={contractor}
            suggest={async (query) => (person ? contractorsForUser(person, query) : [])}
            onChange={setContractor}
          />
        )}
      </Field>
      <Field label={t('add.contract.paymentDate')} name="paidOn" error={errors.paidOn}>
        {(control) => <DateInput control={control} value={paidOn} onChange={setPaidOn} quick />}
      </Field>
      <Field label={t('common.notes')}>
        {(control) => (
          <Suggested
            control={control}
            value={notes}
            suggest={async (query) => (person ? contractNotesForUser(person, query) : [])}
            onChange={setNotes}
          />
        )}
      </Field>
      {existing ? null : <RepeatFields value={repeat} onChange={setRepeat} error={errors.end} />}
      <div className="form__foot">
        {aside}
        <Button variant="primary" icon="check" loading={saving} disabled={!users.length} onClick={submit}>
          {existing ? t('add.saveChanges') : t('common.save')}
        </Button>
      </div>
    </div>
  )
}
