import { useState } from 'react'
import { t } from '../core/i18n.js'
import { isTracked, SINGLE_UNIT_CLASSES } from '../core/operations.js'
import { ASSET_CLASSES } from '../core/portfolio.js'
import { formatUnitPriceInput, parseUnitPrice } from '../core/units.js'
import { todayIso } from '../core/util.js'
import { Button, Dialog, Field, Input, Segmented, Select } from '../components/ui'
import { assetClassLabel } from '../lib/labels'
import { setPrice } from '../state/portfolio'
import { save, useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { Asset, AssetClass } from '../state/types'
import { DateInput, PeopleField } from './fields'
import { IconPicker } from './IconPicker'
import { useForm } from './useForm'

export function AssetSheet({ asset, onClose }: { asset?: Asset; onClose: () => void }) {
  const { assets } = useReplica()

  const [name, setName] = useState(asset?.name ?? '')
  const [symbol, setSymbol] = useState(asset?.symbol ?? '')
  const [assetClass, setAssetClass] = useState<AssetClass>(asset?.asset_class ?? 'etf')
  // A new one follows from its type. An existing one keeps what it was saved
  // with: its operations were entered under it, and mean something else without.
  const [tracked, setTracked] = useState(asset ? isTracked(asset) : true)
  const [account, setAccount] = useState(asset?.account ?? '')
  const [owner, setOwner] = useState(asset?.user_id ?? '')
  const [icon, setIcon] = useState(asset?.icon ?? '')
  const [notes, setNotes] = useState(asset?.notes ?? '')
  const { root, errors, passes, saving, once, changed } = useForm(
    { name, symbol, assetClass, tracked, account, owner, icon, notes })

  const submit = () => once(async () => {
    if (!passes([['name', !!name.trim(), t('asset.error.name')]])) return
    await save('assets', {
      name: name.trim(),
      symbol: symbol.trim(),
      asset_class: assetClass,
      account: account.trim(),
      user_id: owner,
      quantity_tracked: tracked ? 1 : 0,
      icon: icon.trim(),
      sort_order: asset?.sort_order ?? Math.max(-1, ...assets.map((one) => one.sort_order)) + 1,
      notes: notes.trim(),
      closed: asset?.closed ?? 0,
    }, asset)
    toast(t('investments.assetSaved'))
    onClose()
  })

  return (
    <Dialog
      title={asset ? asset.name : t('investments.newAsset')}
      onClose={onClose}
      changed={changed}
      footer={(
        <Button variant="primary" block icon="check" loading={saving} onClick={submit}>
          {asset ? t('add.saveChanges') : t('common.save')}
        </Button>
      )}
    >
      <div className="form" ref={root}>
        <Field label={t('common.name')} name="name" error={errors.name}>
          {(control) => <Input {...control} value={name} onChange={(event) => setName(event.target.value)} />}
        </Field>
        <Field label={t('asset.class')}>
          {(control) => (
            <Select
              {...control}
              value={assetClass}
              onChange={(event) => {
                const next = event.target.value as AssetClass
                setAssetClass(next)
                if (!asset) setTracked(!SINGLE_UNIT_CLASSES.has(next))
              }}
            >
              {(ASSET_CLASSES as AssetClass[]).map((one) => (
                <option key={one} value={one}>{assetClassLabel(one)}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('asset.tracked')} hint={t('asset.tracked.hint')}>
          <Segmented
            wrap
            options={[
              { value: 'units', label: t('asset.tracked.units') },
              { value: 'single', label: t('asset.tracked.single') },
            ]}
            value={tracked ? 'units' : 'single'}
            onChange={(value) => setTracked(value === 'units')}
          />
        </Field>
        <Field label={t('asset.symbol')} hint={t('asset.symbolHint')}>
          {(control) => (
            <Input
              {...control}
              className="code"
              placeholder={t('asset.symbolPlaceholder')}
              autoCapitalize="characters"
              spellCheck={false}
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('asset.account')}>
          {(control) => (
            <Input
              {...control}
              placeholder={t('asset.accountPlaceholder')}
              value={account}
              onChange={(event) => setAccount(event.target.value)}
            />
          )}
        </Field>
        <PeopleField
          label={t('asset.owner')}
          name="owner"
          hint={t('asset.owner.hint')}
          single
          household={t('asset.owner.household')}
          value={[owner]}
          onChange={([id]) => setOwner(id)}
        />
        <IconPicker label={t('asset.icon')} value={icon} onChange={setIcon} />
        <Field label={t('common.notes')}>
          {(control) => <Input {...control} value={notes} onChange={(event) => setNotes(event.target.value)} />}
        </Field>
      </div>
    </Dialog>
  )
}

export function PriceSheet({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { valuations } = useReplica()
  // A day that has a price already shows it, rather than an empty field that
  // would replace it without a word.
  const known = (day: string) => {
    const found = valuations.find((one) => one.asset_id === asset.id && one.date === day)
    return found ? formatUnitPriceInput(found.unit_price_micro_cents) : ''
  }
  const [date, setDate] = useState(todayIso())
  const [price, setPriceText] = useState(() => known(todayIso()))
  const { root, errors, passes, saving, once, changed } = useForm({ date, price })
  const tracked = isTracked(asset)

  const submit = () => once(async () => {
    const micro = parseUnitPrice(price)
    if (!passes([
      ['price', micro !== null, t('valuation.error.price')],
      ['date', !!date, t('invTx.error.date')],
    ])) return
    await setPrice(asset.id, date, micro!, 'manual')
    toast(t('valuation.saved'))
    onClose()
  })

  return (
    <Dialog
      title={t('valuation.title', { name: asset.name })}
      onClose={onClose}
      changed={changed}
      footer={(
        <Button variant="primary" block icon="check" loading={saving} onClick={submit}>
          {t('common.save')}
        </Button>
      )}
    >
      <div className="form" ref={root}>
        <Field
          label={t(tracked ? 'valuation.unitPrice' : 'valuation.totalValue')}
          name="price"
          error={errors.price}
          hint={t(tracked ? 'valuation.unitPrice.hint' : 'valuation.totalValue.hint')}
        >
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              value={price}
              onChange={(event) => setPriceText(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t('valuation.date')}
          name="date"
          error={errors.date}
          hint={known(date) && price !== known(date)
            ? t('valuation.replaces', { price: known(date) }) : undefined}
        >
          {(control) => (
            <DateInput
              control={control}
              quick
              value={date}
              onChange={(next) => {
                setDate(next)
                // One typed by hand stays: it is what they came to write down.
                if (price === known(date)) setPriceText(known(next))
              }}
            />
          )}
        </Field>
      </div>
    </Dialog>
  )
}
