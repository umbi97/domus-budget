import { useRef, useState } from 'react'
import { placer } from '../core/categories.js'
import { descriptionsForSubject, lastCategoryForPair, transactionSubjects } from '../core/data.js'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import { kindOf, sizeOf, stored } from '../core/kinds.js'
import { divide, EQUALLY, peopleIn, peopleOf, splitBy, splitOf, type Split } from '../core/split.js'
import { formatMoney, todayIso } from '../core/util.js'
import { Button, Field, Segmented } from '../components/ui'
import { save, useReplica, type Draft } from '../state/replica'
import type { Kind, Transaction } from '../state/types'
import { AmountInput, CategoryFields, DateInput, PeopleField, Suggested, useFiling } from './fields'
import { endsAfter, ONCE, RepeatFields, startRepeating, type Repeat } from './Repeat'
import { PartsField, SplitChoice, whatIsWrong } from './Split'
import type { FormProps } from './types'
import { useForm } from './useForm'

export function TransactionForm({
  existing, cents: typed, kind: chosen, onSaved, aside, draft, onDraft, record,
}: FormProps<Transaction> & {
  kind?: Kind
  /** Writes it, for one that comes from something that happened: that happened
      once, so there is no repeating it. */
  record?: (values: Draft<'transactions'>) => Promise<unknown>
}) {
  const { users, categories } = useReplica()

  const [ownKind, setKind] = useState<Kind>(existing ? kindOf(existing) : draft?.kind ?? 'expense')
  const [amount, setAmount] = useState(existing ? formatAmountInput(sizeOf(existing)) : draft?.amount ?? '')
  const [date, setDate] = useState(existing?.date ?? draft?.date ?? todayIso())
  const [subject, setSubject] = useState(existing?.subject ?? draft?.subject ?? '')
  const [description, setDescription] = useState(existing?.description ?? draft?.description ?? '')
  const [filing, file] = useFiling(existing ?? draft?.filing)
  const { category, subcategory } = filing
  const [suggested, setSuggested] = useState(false)
  // The whole household is the common case.
  const [people, setPeople] = useState<string[]>(() => (
    existing ? peopleIn(existing.shares, users) : draft?.people ?? users.map((user) => user.id)))
  const [split, setSplit] = useState<Split>(
    () => (existing ? splitOf(existing.shares) : draft?.split ?? EQUALLY))
  const [repeat, setRepeat] = useState<Repeat>(draft?.repeat ?? ONCE)
  const { root, errors, passes, saving, once, writing } = useForm(
    { kind: ownKind, amount, date, subject, description, filing, people, split, repeat }, onDraft)

  const kind = chosen ?? ownKind
  const cents = typed === undefined ? parseAmount(amount) : typed
  const between = people.length > 1 ? split : EQUALLY

  // A pair of subject and description used before brings back the category it
  // was filed under. Only when somebody settles on the pair: opening an entry to
  // correct it never touches the category it has.
  const lookup = useRef(0)
  const suggest = async (forSubject: string, forDescription: string) => {
    lookup.current += 1
    const turn = lookup.current
    const match = await lastCategoryForPair(forSubject, forDescription)
    if (turn !== lookup.current) return
    const last = match && placer(categories)(match)
    const row = last && categories.find((one) => one.name === last.category)
    setSuggested(!!row)
    if (row) file(row.name, row.subcategories.includes(last.subcategory) ? last.subcategory : '')
  }
  const choose = (nextCategory: string, nextSubcategory: string) => {
    // Chosen by hand: a lookup still on its way must not undo it.
    lookup.current += 1
    setSuggested(false)
    file(nextCategory, nextSubcategory)
  }

  const submit = () => once(async () => {
    const { parts, problem } = divide(between, people, cents)
    if (!passes([
      ['amount', cents !== null && cents > 0, t('add.error.amount')],
      ['category', !!category, t('add.error.category')],
      ['subcategory', !category || !!subcategory, t('add.error.subcategory')],
      ['people', people.length > 0, t('add.error.people')],
      ['split', !problem, whatIsWrong(problem, between.how, users)],
      ['date', !!date, t('add.error.date')],
      ['end', endsAfter(repeat, date), t('add.error.endAfterDate')],
    ])) return
    const values = {
      ...stored(kind, cents!),
      subject: subject.trim(),
      description: description.trim(),
      category,
      subcategory,
    }
    if (repeat.frequency !== 'none') {
      await writing(() => (
        startRepeating('transaction', repeat, date, { ...values, ...peopleOf(parts!) })))
      return onSaved(t('add.recurrenceCreated'))
    }
    const shares = splitBy(values.amount_cents, parts!)
    const entry = { ...values, date, shares }
    await writing(() => (record ? record(entry) : save('transactions', entry, existing)))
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
              { value: 'refund', label: t('add.refund'), icon: 'refund' },
            ]}
            value={kind}
            onChange={setKind}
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
        hint={suggested ? t('add.suggested') : kind === 'refund' ? t('add.refund.hint') : undefined}
        onChange={choose}
      />
      <PeopleField
        label={t('add.person')}
        name="people"
        error={errors.people}
        hint={users.length > 1 && people.length === 1 ? t('add.peopleHint') : undefined}
        value={people}
        onChange={setPeople}
        cents={between.how === 'equal' ? cents : null}
      >
        {people.length > 1
          ? <SplitChoice people={people} cents={cents} value={split} onChange={setSplit} /> : null}
      </PeopleField>
      {between.how === 'equal' ? null : (
        <PartsField
          people={people}
          cents={cents}
          value={split}
          onChange={setSplit}
          failed={!!errors.split}
        />
      )}
      <Field label={t('add.date')} name="date" error={errors.date}>
        {(control) => <DateInput control={control} value={date} onChange={setDate} quick />}
      </Field>
      {existing || record ? null : <RepeatFields value={repeat} onChange={setRepeat} error={errors.end} />}
      <div className="form__foot">
        {aside}
        <Button variant="primary" icon="check" loading={saving} disabled={!users.length} onClick={submit}>
          {existing ? t('add.saveChanges') : t('common.save')}
        </Button>
      </div>
    </div>
  )
}
