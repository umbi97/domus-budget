import { useEffect, useState } from 'react'
import { invoiceNotesForUser, invoiceSubjectsForUser, nextInvoiceNumber } from '../core/data.js'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { formatMoney, todayIso } from '../core/util.js'
import { Button, Field, Input, Segmented } from '../components/ui'
import { save, useReplica } from '../state/replica'
import type { Invoice, InvoiceType } from '../state/types'
import { AmountInput, DateInput, PeopleField, Suggested } from './fields'
import { endsAfter, ONCE, RepeatFields, startRepeating, type Repeat } from './Repeat'
import type { FormProps } from './types'
import { useForm } from './useForm'

export function InvoiceForm({ existing, cents: typed, onSaved, aside, draft, onDraft }: FormProps<Invoice>) {
  const { users } = useReplica()

  const [person, setPerson] = useState<string>(existing?.user_id ?? draft?.person ?? users[0]?.id ?? '')
  const [issued, setIssued] = useState(existing?.issue_date ?? draft?.issued ?? todayIso())
  const [number, setNumber] = useState(existing ? String(existing.number) : draft?.number ?? '')
  const [numbered, setNumbered] = useState(!!existing || !!draft?.number)
  const [type, setType] = useState<InvoiceType>(existing?.invoice_type ?? draft?.type ?? 'electronic')
  const [amount, setAmount] = useState(existing ? formatAmountInput(existing.amount_cents) : '')
  const [subject, setSubject] = useState(existing?.subject ?? draft?.subject ?? '')
  const [paid, setPaid] = useState(existing ? !!existing.payment_date : !!draft?.paid)
  const [paidOn, setPaidOn] = useState(existing?.payment_date || draft?.paidOn || todayIso())
  const [notes, setNotes] = useState(existing?.notes ?? draft?.notes ?? '')
  const [repeat, setRepeat] = useState<Repeat>(draft?.repeat ?? ONCE)
  const { root, errors, passes, saving, once, writing } = useForm({
    // The number only once it is somebody's: until then it is worked out.
    person, issued, number: numbered ? number : '', type, amount, subject, paid, paidOn, notes, repeat,
  }, onDraft)

  const cents = typed === undefined ? parseAmount(amount) : typed

  // The next one of that person's year, until somebody writes another.
  useEffect(() => {
    if (numbered || !person) return
    let wanted = true
    nextInvoiceNumber(person, Number((issued || todayIso()).slice(0, 4)))
      .then((next) => { if (wanted) setNumber(String(next)) })
    return () => { wanted = false }
  }, [numbered, person, issued])

  const submit = () => once(async () => {
    const repeats = repeat.frequency !== 'none'
    const chosenNumber = Number(number)
    if (!passes([
      ['amount', cents !== null && cents > 0, t('add.error.amount')],
      ['person', !!person, t('add.invoice.errorPerson')],
      ['issued', !!issued, t('add.invoice.errorIssueDate')],
      ['number', repeats || (Number.isInteger(chosenNumber) && chosenNumber > 0),
        t('add.invoice.errorNumber')],
      ['paidOn', repeats || !paid || !!paidOn, t('add.invoice.errorPaymentDate')],
      ['end', endsAfter(repeat, issued), t('add.error.endAfterIssue')],
    ])) return
    const values = {
      user_id: person,
      invoice_type: type,
      amount_cents: cents!,
      subject: subject.trim(),
      notes: notes.trim(),
    }
    if (repeats) {
      // Each occurrence takes the next number of its own year, and starts unpaid.
      await writing(() => startRepeating('invoice', repeat, issued, values))
      return onSaved(t('add.recurrenceCreated'))
    }
    await writing(() => save('invoices', {
      ...values,
      year: Number(issued.slice(0, 4)),
      number: chosenNumber,
      issue_date: issued,
      payment_date: paid ? paidOn : null,
    }, existing))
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
      <Field label={t('add.invoice.recipient')}>
        {(control) => (
          <Suggested
            control={control}
            value={subject}
            suggest={async (query) => (person ? invoiceSubjectsForUser(person, query) : [])}
            onChange={setSubject}
          />
        )}
      </Field>
      <Field label={t('add.invoice.issueDate')} name="issued" error={errors.issued}>
        {(control) => <DateInput control={control} value={issued} onChange={setIssued} quick />}
      </Field>
      {repeat.frequency === 'none' ? (
        <>
          <Field
            label={t('add.invoice.number')}
            name="number"
            error={errors.number}
            hint={t('add.invoice.numberHint')}
          >
            {(control) => (
              <Input
                {...control}
                type="number"
                min={1}
                inputMode="numeric"
                value={number}
                onChange={(event) => {
                  setNumbered(true)
                  setNumber(event.target.value)
                }}
              />
            )}
          </Field>
          <Field label={t('add.invoice.payment')} name="paidOn" error={errors.paidOn}>
            <Segmented
              options={[
                { value: 'unpaid', label: t('add.invoice.unpaid') },
                { value: 'paid', label: t('add.invoice.paid') },
              ]}
              value={paid ? 'paid' : 'unpaid'}
              onChange={(value) => setPaid(value === 'paid')}
            />
            {paid ? (
              <Input
                type="date"
                className="form__under"
                aria-label={t('add.contract.paymentDate')}
                value={paidOn}
                onChange={(event) => setPaidOn(event.target.value)}
              />
            ) : null}
          </Field>
        </>
      ) : null}
      <Field label={t('add.invoice.type')}>
        <Segmented
          options={[
            { value: 'electronic', label: t('movements.invoiceType.electronic') },
            { value: 'manual', label: t('movements.invoiceType.manual') },
          ]}
          value={type}
          onChange={setType}
        />
      </Field>
      <Field label={t('common.notes')}>
        {(control) => (
          <Suggested
            control={control}
            value={notes}
            suggest={async (query) => (person ? invoiceNotesForUser(person, query) : [])}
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
