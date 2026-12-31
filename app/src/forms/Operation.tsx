import { useEffect, useState } from 'react'
import { placer } from '../core/categories.js'
import { getMeta, setMeta } from '../core/db.js'
import { formatAmountInput, parseAmount } from '../core/formula.js'
import { t } from '../core/i18n.js'
import {
  CASH_DIRECTION, impliedUnitPrice, INVESTMENT_KINDS, isTracked, kindMovesUnits, oversellCausedBy,
} from '../core/operations.js'
import { formatQuantity, formatQuantityInput, formatUnitPrice, parseQuantity } from '../core/units.js'
import { formatDate, splitEqually, todayIso } from '../core/util.js'
import { Button, EmptyState, Field, Input, Segmented, Select } from '../components/ui'
import { kindLabel } from '../lib/labels'
import { save, useReplica } from '../state/replica'
import type { Operation, OperationKind } from '../state/types'
import { AssetSheet } from './Asset'
import { AmountInput, CategoryFields, DateInput, PeopleField, useFiling } from './fields'
import type { FormProps } from './types'
import { useForm, type Check } from './useForm'

/** The category used last for this is almost certainly the one wanted again. */
const CASH_CATEGORY = 'invest:cashCategory'

interface Props extends Omit<FormProps<Operation>, 'onSaved'> {
  /** The asset it is about, when the screen it was opened from knows. */
  assetId?: string
  /** The last step of closing that asset: a sale of all that is left, filled in,
      with nothing at all a valid amount to have received for it. */
  closing?: { quantityMicro: number; amountCents: number }
  onSaved: (message: string, date: string) => void | Promise<void>
}

export function OperationForm({
  existing, cents: typed, assetId: about, closing, onSaved, aside, draft, onDraft,
}: Props) {
  const { assets, users, categories, investment_transactions: operations } = useReplica()
  // Nothing new is recorded on a closed asset, but its history stays editable.
  const choosable = assets.filter((asset) => !asset.closed || asset.id === existing?.asset_id)

  const [chosen, setChosen] = useState<string>(
    existing?.asset_id ?? about ?? draft?.asset ?? choosable[0]?.id ?? '')
  const [kind, setKind] = useState<OperationKind>(
    existing?.kind ?? draft?.kind ?? (closing ? 'sell' : 'buy'))
  const [date, setDate] = useState(existing?.date ?? draft?.date ?? todayIso())
  const [quantity, setQuantity] = useState<string>(() => {
    const micro = closing?.quantityMicro || existing?.quantity_micro
    return micro ? formatQuantityInput(micro) : draft?.quantity ?? ''
  })
  const [amount, setAmount] = useState(() => {
    const cents = closing?.amountCents ?? existing?.amount_cents
    return cents === undefined ? '' : formatAmountInput(cents)
  })
  const [fees, setFees] = useState<string>(
    existing?.fees_cents ? formatAmountInput(existing.fees_cents) : draft?.fees ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? draft?.notes ?? '')

  // Buying a fund is money moving from one place it is kept to another, not an
  // expense, so nothing here reaches the ledger by itself. The cash did leave
  // the account, though, and a household that keeps track of it can say so.
  //
  // The link is one way. Editing the operation later leaves the entry as it is,
  // and one that has an entry is not offered a second: two devices editing the
  // two sides apart would fight, and the loser would be somebody's balance.
  const [inLedger, setInLedger] = useState(!!draft?.inLedger)
  const [filing, file] = useFiling(draft?.filing)
  const { category, subcategory } = filing
  const [people, setPeople] = useState<string[]>(() => draft?.people ?? users.map((user) => user.id))
  useEffect(() => {
    if (draft?.filing) return
    getMeta(CASH_CATEGORY).then((saved) => {
      const last = saved && placer(categories)(saved)
      const row = categories.find((one) => one.name === last?.category)
      if (row) file(row.name, row.subcategories.includes(last.subcategory) ? last.subcategory : '')
    })
    // Only what to start from: once, whatever the categories do afterwards.
  }, [])

  const { root, errors, passes, saving, once, writing } = useForm({
    asset: chosen, kind, date, quantity, amount, fees, notes, inLedger,
    // Until it goes into the ledger the category is only a proposal.
    ...(inLedger ? { filing, people } : {}),
  }, onDraft)

  // The one created from here is the only one there is.
  const assetId = chosen || choosable[0]?.id || ''
  const asset = assets.find((one) => one.id === assetId)
  if (!asset) return <NoAssets />

  const tracked = isTracked(asset)
  const trades = kindMovesUnits(kind)
  const countsUnits = tracked && trades
  const cents = typed === undefined ? parseAmount(amount) : typed
  const feesCents = trades ? parseAmount(fees) ?? 0 : 0
  const quantityMicro = countsUnits ? parseQuantity(quantity) ?? 0 : 0
  // Worked out and never stored: seeing it is how two wrong figures are noticed.
  const unitPrice = impliedUnitPrice({ kind, amountCents: cents ?? 0, feesCents, quantityMicro })
  const linked = existing?.linked_transaction_id ?? null
  // An entry needs somebody it belongs to, and a category to be filed under.
  const canLink = !linked && users.length > 0 && categories.length > 0

  const submit = () => once(async () => {
    const checks: Check[] = [
      ['quantity', !countsUnits || quantityMicro > 0, t('invTx.error.quantity')],
      ['amount', cents !== null && (cents > 0 || (!!closing && cents === 0)), t('invTx.error.amount')],
      ['fees', !trades || !fees.trim() || parseAmount(fees) !== null, t('invTx.error.fees')],
      ['date', !!date, t('invTx.error.date')],
    ]
    if (inLedger) {
      checks.push(
        ['category', !!category, t('add.error.category')],
        ['subcategory', !category || !!subcategory, t('add.error.subcategory')],
        ['people', people.length > 0, t('add.error.people')],
      )
    }
    if (!passes(checks)) return

    const values = {
      asset_id: assetId,
      date,
      kind,
      quantity_micro: quantityMicro,
      amount_cents: cents!,
      fees_cents: feesCents,
      notes: notes.trim(),
      linked_transaction_id: linked,
    }
    // Same order as the row about to be stored, so that two operations of one
    // day are looked at the way the portfolio will.
    const candidate = { ...existing, ...values, id: existing?.id ?? '', created_at: existing?.created_at ?? '~' }
    const oversell = oversellCausedBy(candidate, existing, operations, assets)
    if (oversell) {
      passes([[countsUnits ? 'quantity' : 'kind', false, t(
        oversell.op === candidate ? 'invTx.error.oversell' : 'invTx.error.oversellLater',
        { held: formatQuantity(oversell.heldMicro), date: formatDate(oversell.op.date) },
      )]])
      return
    }

    // An account closed with nothing in it to take out: closing it is all there
    // is to record. Units always need the sale that removes them.
    if (cents! > 0 || countsUnits) {
      await writing(async () => {
        if (inLedger && cents! > 0) {
          // First, because the operation stores its id.
          const entry = await save('transactions', {
            date,
            amount_cents: cents!,
            direction: CASH_DIRECTION[kind] as 'income' | 'expense',
            subject: asset.name,
            description: t('invTx.movementDescription', { kind: kindLabel(kind, tracked) }),
            category,
            subcategory,
            shares: splitEqually(cents!, people),
          })
          values.linked_transaction_id = entry.id
          await setMeta(CASH_CATEGORY, {
            category_id: entry.category_id, category, subcategory_id: entry.subcategory_id, subcategory,
          })
        }
        await save('investment_transactions', values, existing)
      })
    }
    await onSaved(t('investments.operationSaved'), date)
  })

  return (
    <div className="form" ref={root}>
      {closing ? null : (
        <>
          <Field label={t('invTx.asset')}>
            {(control) => (
              <Select {...control} value={assetId} onChange={(event) => setChosen(event.target.value)}>
                {choosable.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.symbol ? `${one.name} · ${one.symbol}` : one.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('invTx.kind')} name="kind" error={errors.kind}>
            <Segmented
              wrap
              options={(INVESTMENT_KINDS as OperationKind[]).map((value) => (
                { value, label: kindLabel(value, tracked) }))}
              value={kind}
              onChange={setKind}
            />
          </Field>
        </>
      )}
      {countsUnits ? (
        <Field
          label={t('invTx.quantity')}
          name="quantity"
          error={errors.quantity}
          hint={unitPrice === null
            ? t('invTx.quantityHint')
            : t('invTx.unitPricePreview', { price: formatUnitPrice(unitPrice) })}
        >
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              placeholder={t('invTx.quantityPlaceholder')}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          )}
        </Field>
      ) : null}
      {typed === undefined ? (
        <Field
          label={closing ? t('investments.closing.amount') : t('invTx.amount')}
          name="amount"
          error={errors.amount}
          hint={closing ? t('investments.closing.amountHint') : t('invTx.amountHint')}
        >
          {(control) => <AmountInput control={control} value={amount} onChange={setAmount} />}
        </Field>
      ) : null}
      {trades ? (
        <Field label={t('invTx.fees')} name="fees" error={errors.fees} hint={t('invTx.feesHint')}>
          {(control) => <AmountInput control={control} value={fees} onChange={setFees} placeholder="" />}
        </Field>
      ) : null}
      <Field label={t('invTx.date')} name="date" error={errors.date}>
        {(control) => <DateInput control={control} value={date} onChange={setDate} quick />}
      </Field>
      <Field label={t('common.notes')}>
        {(control) => (
          <Input {...control} value={notes} onChange={(event) => setNotes(event.target.value)} />
        )}
      </Field>

      {linked ? <p className="field-hint">{t('invTx.alreadyLinked')}</p> : null}
      {canLink ? (
        <div className="form__also">
          <label className="check">
            <input
              type="checkbox"
              checked={inLedger}
              onChange={(event) => setInLedger(event.target.checked)}
            />
            <span>
              <span className="check__name">{t('invTx.alsoMovement')}</span>
              <span className="field-hint">{t('invTx.alsoMovement.hint')}</span>
            </span>
          </label>
          {inLedger ? (
            <>
              <CategoryFields
                category={category}
                subcategory={subcategory}
                errors={errors}
                onChange={file}
              />
              <PeopleField
                label={t('add.person')}
                name="people"
                error={errors.people}
                value={people}
                onChange={setPeople}
                cents={cents}
              />
            </>
          ) : null}
        </div>
      ) : null}

      <div className="form__foot">
        {aside}
        <Button variant="primary" icon="check" loading={saving} onClick={submit}>
          {closing ? t('investments.closeAsset') : existing ? t('add.saveChanges') : t('common.save')}
        </Button>
      </div>
    </div>
  )
}

/** An operation belongs to something, and there is nothing yet. */
function NoAssets() {
  const [creating, setCreating] = useState(false)
  return (
    <>
      <EmptyState
        title={t('investments.noAssets.title')}
        says={t('investments.noAssets.body')}
        action={<Button variant="primary" onClick={() => setCreating(true)}>{t('investments.newAsset')}</Button>}
      />
      {creating ? <AssetSheet onClose={() => setCreating(false)} /> : null}
    </>
  )
}
