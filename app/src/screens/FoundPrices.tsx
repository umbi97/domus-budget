import { useState } from 'react'
import { getCurrency, t } from '../core/i18n.js'
import { offerOf } from '../core/quotes.js'
import { formatUnitPrice, formatUnitPriceInput } from '../core/units.js'
import { todayIso } from '../core/util.js'
import { Button, Dialog } from '../components/ui'
import { setPrice } from '../state/portfolio'
import { toast } from '../state/toast'
import type { Asset } from '../state/types'
import { useChanged } from '../state/unsaved'

export type Quotes = Record<string, { microCents: number; currency: string | null } | null>

/** What the provider answered, before any of it is written down.
    A price is only a number until somebody knows its currency. A share listed in
    New York is quoted in dollars, and saved as it comes it would be read as so
    many euro. So one in another currency is shown and cannot be saved, and one
    whose currency nobody stated has to be ticked by hand. */
export function FoundPrices({ assets, quotes, onClose }: {
  assets: Asset[]
  quotes: Quotes
  onClose: () => void
}) {
  const currency = getCurrency()
  const offers = assets.map((asset) => {
    const quote = quotes[asset.symbol.trim()] ?? null
    return { asset, quote, offer: offerOf(quote, currency) as 'none' | 'foreign' | 'unsure' | 'sure' }
  })
  const [chosen, setChosen] = useState(() => new Set(
    offers.filter(({ offer }) => offer === 'sure').map(({ asset }) => asset.id),
  ))
  const [saving, setSaving] = useState(false)
  const changed = useChanged([...chosen].sort())

  const submit = async () => {
    setSaving(true)
    for (const { asset, quote } of offers) {
      if (chosen.has(asset.id)) await setPrice(asset.id, todayIso(), quote!.microCents, 'quotes')
    }
    toast(t('investments.fetchPrices.done', { count: chosen.size }))
    onClose()
  }

  return (
    <Dialog
      title={t('investments.fetchPrices.title')}
      onClose={onClose}
      changed={changed}
      footer={(
        <Button variant="primary" block loading={saving} disabled={!chosen.size} onClick={submit}>
          {t('investments.fetchPrices.save', { count: chosen.size })}
        </Button>
      )}
    >
      <div className="stack">
        {offers.map(({ asset, quote, offer }) => (
          <label className="check" key={asset.id}>
            <input
              type="checkbox"
              disabled={offer === 'none' || offer === 'foreign'}
              checked={chosen.has(asset.id)}
              onChange={(event) => {
                const next = new Set(chosen)
                if (event.target.checked) next.add(asset.id)
                else next.delete(asset.id)
                setChosen(next)
              }}
            />
            <span>
              <span className="check__name">{asset.name}</span>
              <span className="field-hint">{words(asset, quote, offer, currency)}</span>
            </span>
          </label>
        ))}
      </div>
    </Dialog>
  )
}

function words(asset: Asset, quote: Quotes[string], offer: string, currency: string) {
  const symbol = asset.symbol.trim()
  if (!quote) return t('investments.fetchPrices.none', { symbol })
  if (offer === 'foreign') {
    return t('investments.fetchPrices.foreign', { price: formatUnitPrice(quote.microCents, quote.currency), currency })
  }
  // A bare number: the budget's own symbol beside it would say the very thing
  // nobody knows.
  if (offer === 'unsure') return t('investments.fetchPrices.noCurrency', { price: formatUnitPriceInput(quote.microCents) })
  return t('investments.fetchPrices.found', { price: formatUnitPrice(quote.microCents, quote.currency), symbol })
}
