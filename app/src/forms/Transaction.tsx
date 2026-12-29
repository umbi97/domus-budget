import { useRef, useState } from 'react'
import { descriptionsForSubject, lastCategoryForPair, transactionSubjects } from '../core/data.js'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { formatMoney, splitEqually, todayIso } from '../core/util.js'
import { Button, Field, Segmented } from '../components/ui'
import { save, useReplica } from '../state/replica'
import type { Direction, Transaction } from '../state/types'
import { AmountInput, CategoryFields, DateInput, PeopleField, Suggested } from './fields'
import { endsAfter, ONCE, RepeatFields, startRepeating } from './Repeat'
import type { FormProps } from './types'
import { useForm } from './useForm'

export function TransactionForm({ existing, cents: typed, direction: chosen, onSaved, aside }:
FormProps<Transaction> & { direction?: Direction }) {
  const { users, categories } = useReplica()
  const { root, errors, passes, saving, once } = useForm()

  const [ownDirection, setDirection] = useState<Direction>(existing?.direction ?? 'expense')
  const [amount, setAmount] = useState(existing ? formatAmountInput(existing.amount_cents) : '')
  const [date, setDate] = useState(existing?.date ?? todayIso())
  const [subject, setSubject] = useState(existing?.subject ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [category, setCategory] = useState(existing?.category ?? '')
  const [subcategory, setSubcategory] = useState(existing?.subcategory ?? '')
  const [suggested, setSuggested] = useState(false)
  // The whole household is the common case.
  const [people, setPeople] = useState(
    () => existing?.shares.map((share) => share.user_id) ?? users.map((user) => user.id))
  const [repeat, setRepeat] = useState(ONCE)

  const direction = chosen ?? ownDirection
  const cents = typed === undefined ? parseAmount(amount) : typed

  // A pair of subject and description used before brings back the category it
  // was filed under. Only when somebody settles on the pair: opening an entry to
  // correct it never touches the category it has.
  const lookup = useRef(0)
  const suggest = async (forSubject: string, forDescription: string) => {
    lookup.current += 1
    const turn = lookup.current
    const match = await lastCategoryForPair(forSubject, forDescription)
    if (turn !== lookup.current) return
    const row = match && categories.find((one) => one.name === match.category)
    setSuggested(!!row)
    if (!row) return
    setCategory(row.name)
    setSubcategory(row.subcategories.includes(match.subcategory) ? match.subcategory : '')
  }
  const choose = (nextCategory: string, nextSubcategory: string) => {
    // Chosen by hand: a lookup still on its way must not undo it.
    lookup.current += 1
    setSuggested(false)
    setCategory(nextCategory)
    setSubcategory(nextSubcategory)
  }

  const submit = () => once(async () => {
    if (!passes([
      ['amount', cents !== null && cents > 0, t('add.error.amount')],
      ['category', !!category, t('add.error.category')],
      ['subcategory', !category || !!subcategory, t('add.error.subcategory')],
      ['people', people.length > 0, t('add.error.people')],
      ['date', !!date, t('add.error.date')],
      ['end', endsAfter(repeat, date), t('add.error.endAfterDate')],
    ])) return
    const values = {
      amount_cents: cents!,
      direction,
      subject: subject.trim(),
      description: description.trim(),
      category,
      subcategory,
    }
    if (repeat.frequency !== 'none') {
      await startRepeating('transaction', repeat, date, { ...values, user_ids: people })
      return onSaved(t('add.recurrenceCreated'))
    }
    await save('transactions', { ...values, date, shares: splitEqually(cents!, people) }, existing)
    onSaved(existing ? t('movements.saved') : t('add.savedAmount', { amount: formatMoney(cents) }))
  })

  return (
    <div className="form" ref={root}>
      {chosen ? null : (
        <Field label={t('add.direction')}>
          <Segmented
            options={[
              { value: 'expense', label: t('add.expense'), icon: 'arrow-up' },
              { value: 'income', label: t('add.income'), icon: 'arrow-down' },
            ]}
            value={direction}
            onChange={setDirection}
          />
        </Field>
      )}
      {typed === undefined ? (
        <Field label={t('add.amount')} name="amount" error={errors.amount}>
          {(control) => <AmountInput control={control} value={amount} onChange={setAmount} />}
        </Field>
      ) : null}
      <Field label={t('add.subject')}>
        {(control) => (
          <Suggested
            control={control}
            value={subject}
            placeholder={t('add.subjectPlaceholder')}
            suggest={transactionSubjects}
            onChange={setSubject}
            onCommit={(text) => suggest(text, description)}
          />
        )}
      </Field>
      <Field label={t('add.description')}>
        {(control) => (
          <Suggested
            control={control}
            value={description}
            placeholder={t('add.descriptionPlaceholder')}
            suggest={(query) => descriptionsForSubject(subject, query)}
            onChange={setDescription}
            onCommit={(text) => suggest(subject, text)}
          />
        )}
      </Field>
      <CategoryFields
        category={category}
        subcategory={subcategory}
        saved={existing}
        errors={errors}
        hint={suggested ? t('add.suggested') : undefined}
        onChange={choose}
      />
      <PeopleField
        label={t('add.person')}
        name="people"
        error={errors.people}
        hint={users.length > 1 ? t('add.peopleHint') : undefined}
        value={people}
        onChange={setPeople}
        cents={cents}
      />
      <Field label={t('add.date')} name="date" error={errors.date}>
        {(control) => <DateInput control={control} value={date} onChange={setDate} quick />}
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
