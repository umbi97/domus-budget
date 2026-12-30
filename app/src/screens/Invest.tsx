import { useEffect, useMemo, useState } from 'react'
import { t } from '../core/i18n.js'
import { isTracked } from '../core/operations.js'
import { allocationByClass, buildPositions, portfolioTotals } from '../core/portfolio.js'
import { DISABLED, fetchQuotes, QuotesError } from '../core/quotes.js'
import { formatQuantity, formatUnitPrice } from '../core/units.js'
import { formatMoney, formatPercent } from '../core/util.js'
import { yearlyReturn } from '../core/yearly.js'
import { ChartPanel, RankedBars } from '../components/charts'
import { RowLine } from '../components/RowLine'
import { Button, Dialog, EmptyState, Glyph, MemberStack, Panel, ReadOnlyNote, Stamp } from '../components/ui'
import { AssetSheet } from '../forms/Asset'
import { PeopleField } from '../forms/fields'
import { OperationForm } from '../forms/Operation'
import { assetClassLabel, signed, signedPercent } from '../lib/labels'
import { useCanEdit } from '../state/budget'
import { useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { AssetClass } from '../state/types'
import { FoundPrices, type Quotes } from './FoundPrices'
import { PositionSheet, type Position } from './Position'
import { ValueOverTime } from './ValueOverTime'

const kept = { person: '', showClosed: false }

/* The second ledger, kept apart from the first on purpose: buying a fund is not
   an expense, it is money moving from one place it is held to another. Nothing
   here reaches the statistics unless an operation was recorded as an entry too. */
export function InvestScreen() {
  const { assets, investment_transactions: operations, valuations } = useReplica()
  const editable = useCanEdit()
  const [person, setPerson] = useState(kept.person)
  const [showClosed, setShowClosed] = useState(kept.showClosed)
  const [open, setOpen] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'operation' | 'asset' | null>(null)
  const [quotes, setQuotes] = useState<Quotes | null>(null)
  const [asking, setAsking] = useState(false)
  useEffect(() => { Object.assign(kept, { person, showClosed }) })

  const positions = useMemo(
    () => (buildPositions(assets, operations, valuations, { userId: person }) as Position[])
      .sort((a, b) => b.valueCents - a.valueCents),
    [assets, operations, valuations, person],
  )
  // Every position, whatever the list is showing: what a closed fund earned was
  // earned, and a total must not change because something was hidden.
  const totals = useMemo(() => portfolioTotals(positions), [positions])
  const yearly = useMemo(() => ({
    all: yearlyReturn(positions, valuations).rate,
    of: new Map(positions.map((one) => [one.asset.id, yearlyReturn([one], valuations).rate])),
  }), [positions, valuations])
  const allocation = useMemo(() => allocationByClass(positions) as {
    assetClass: AssetClass; valueCents: number; share: number; count: number
  }[], [positions])

  // A closed asset with nothing left in it is history. One that still holds
  // something stays in sight regardless: hiding money would be the worse
  // surprise.
  const history = positions.filter((one) => one.asset.closed && !one.held)
  const shown = showClosed ? positions : positions.filter((one) => !history.includes(one))

  const quotable = shown.filter((one) => one.held && one.asset.symbol.trim())
  const ask = async () => {
    setAsking(true)
    try {
      setQuotes(await fetchQuotes(quotable.map((one) => one.asset.symbol.trim())))
    } catch (error) {
      const off = error instanceof QuotesError && error.kind === DISABLED
      toast(t(off ? 'investments.fetchPrices.disabled' : 'investments.fetchPrices.unreachable'), 'err')
    } finally {
      setAsking(false)
    }
  }

  if (!assets.length) {
    return (
      <div className="page">
        <h1 className="page-title">{t('nav.investments')}</h1>
        {editable ? null : <ReadOnlyNote />}
        <div className="sheet">
          <EmptyState
            title={t('investments.empty.title')}
            says={t(editable ? 'investments.empty.body' : 'investments.empty.readOnly')}
            action={editable ? (
              <Button variant="primary" icon="plus" onClick={() => setSheet('asset')}>{t('investments.newAsset')}</Button>
            ) : undefined}
          />
        </div>
        {sheet ? <AssetSheet onClose={() => setSheet(null)} /> : null}
      </div>
    )
  }

  const doubts = [
    totals.unpricedCount && t('investments.note.unpriced', { count: totals.unpricedCount }),
    totals.staleCount && t('investments.note.stale', { count: totals.staleCount }),
  ].filter(Boolean)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('nav.investments')}</h1>
          <p className="quiet">{t('investments.apart')}</p>
        </div>
        {editable ? (
          <div className="acts">
            {quotable.length ? (
              <Button icon="download" loading={asking} onClick={ask}>{t('investments.fetchPrices')}</Button>
            ) : null}
            <Button onClick={() => setSheet('asset')}>{t('investments.newAsset')}</Button>
            <Button variant="primary" icon="plus" onClick={() => setSheet('operation')}>
              {t('investments.newOperation')}
            </Button>
          </div>
        ) : null}
      </div>

      {editable ? null : <ReadOnlyNote />}

      <PeopleField
        label={t('investments.owner.label')}
        name="person"
        single
        household={t('stats.user.everyone')}
        value={[person]}
        onChange={([id]) => setPerson(id)}
      />

      <div className="total-strip total-strip--noted" role="status">
        <Cell label={t('investments.value')} value={formatMoney(totals.valueCents)} />
        <Cell label={t('investments.invested')} value={formatMoney(totals.costBasisCents)} />
        <Cell
          label={t('investments.gain')}
          value={signed(totals.totalReturnCents)}
          green={totals.totalReturnCents > 0}
          notes={[
            // With the amount it is a percentage of, or nobody could check it.
            totals.returnRatio === null ? null : t('investments.gainRatio', {
              percent: formatPercent(totals.returnRatio), amount: formatMoney(totals.peakContributedCents),
            }),
            aYear(yearly.all),
          ]}
        />
        <Cell label={t('investments.income')} value={formatMoney(totals.incomeCents)} green={totals.incomeCents > 0} />
      </div>
      {/* A total built partly out of prices nobody has refreshed says so. */}
      {doubts.length ? <p className="quiet">{doubts.join(' · ')}</p> : null}
      {totals.oversoldCount ? (
        <p className="notice">{t('investments.note.oversold', { count: totals.oversoldCount })}</p>
      ) : null}

      <div className="two-up">
        <Panel
          title={t('investments.positions')}
          action={history.length ? (
            <button type="button" className="link" onClick={() => setShowClosed(!showClosed)}>
              {t(showClosed ? 'investments.hideClosed' : 'investments.showClosed', { count: history.length })}
            </button>
          ) : null}
        >
          {shown.length ? (
            <ul>
              {shown.map((position) => (
                <li key={position.asset.id}>
                  <PositionRow
                    position={position}
                    yearly={yearly.of.get(position.asset.id) ?? null}
                    onOpen={() => setOpen(position.asset.id)}
                  />
                </li>
              ))}
            </ul>
          ) : <p className="panel--pad quiet">{t('investments.noPositions')}</p>}
        </Panel>

        {allocation.length ? (
          <div className="two-up__side">
            <ChartPanel
              title={t('investments.allocation')}
              table={{
                head: [t('investments.col.class'), t('investments.value'), t('investments.col.share')],
                rows: allocation.map((one) => [
                  assetClassLabel(one.assetClass), formatMoney(one.valueCents), formatPercent(one.share),
                ]),
              }}
            >
              <RankedBars
                format={formatMoney}
                items={allocation.map((one) => ({
                  id: one.assetClass,
                  name: assetClassLabel(one.assetClass),
                  cents: one.valueCents,
                  share: one.share,
                  also: t('investments.assetCount', { count: one.count }),
                }))}
              />
            </ChartPanel>
          </div>
        ) : null}

        <ValueOverTime assets={assets} person={person} />
      </div>

      {open ? <PositionSheet assetId={open} onClose={() => setOpen(null)} /> : null}
      {sheet === 'asset' ? <AssetSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'operation' ? (
        <Dialog title={t('investments.newOperation')} onClose={() => setSheet(null)}>
          <OperationForm
            onSaved={(message) => {
              toast(message)
              setSheet(null)
            }}
          />
        </Dialog>
      ) : null}
      {quotes ? (
        <FoundPrices assets={quotable.map((one) => one.asset)} quotes={quotes} onClose={() => setQuotes(null)} />
      ) : null}
    </div>
  )
}

const aYear = (rate: number | null) => (
  rate === null ? null : t('investments.aYear', { percent: signedPercent(rate) }))

function Cell({ label, value, green, notes = [] }: {
  label: string
  value: string
  green?: boolean
  notes?: (string | null)[]
}) {
  return (
    <div className="total-cell">
      <span className="legend">{label}</span>
      <span className="total-cell__fig">
        <span className="total-cell__value" data-income={green || undefined}>{value}</span>
        {notes.map((note) => (note ? <span key={note} className="total-cell__note">{note}</span> : null))}
      </span>
    </div>
  )
}

function PositionRow({ position, yearly, onOpen }: {
  position: Position
  yearly: number | null
  onOpen: () => void
}) {
  const { asset } = position
  // The gain there is in the summary, so that the list adds up to it. Without a
  // price there is none to speak of, unless a sale or a dividend brought one.
  const gained = (position.priced && position.held) || position.totalReturnCents !== 0
  return (
    <RowLine
      quiet={!!asset.closed && !position.held}
      glyph={<Glyph icon={asset.icon} name="wallet" />}
      title={asset.name}
      marks={(
        <>
          {position.oversoldMicro ? <Stamp tone="red" icon="alert">{t('investments.oversoldBadge')}</Stamp> : null}
          {position.held && !position.priced ? <Stamp>{t('investments.unpriced')}</Stamp> : null}
          {position.stale ? <Stamp>{t('investments.staleBadge')}</Stamp> : null}
          {asset.closed ? <Stamp>{t('investments.closedBadge')}</Stamp> : null}
        </>
      )}
      sub={(
        <>
          {asset.user_id ? <MemberStack ids={[asset.user_id]} /> : null}
          <span className="row__text">
            {[
              assetClassLabel(asset.asset_class),
              isTracked(asset) && position.quantityMicro
                ? t('investments.units', { quantity: formatQuantity(position.quantityMicro) }) : null,
              isTracked(asset) && position.priced ? formatUnitPrice(position.unitPriceMicroCents) : null,
              asset.account,
            ].filter(Boolean).join(' · ')}
          </span>
        </>
      )}
      right={(
        <>
          <span className="amount">{formatMoney(position.valueCents)}</span>
          {gained ? (
            <span className="row__gain" data-income={position.totalReturnCents > 0 || undefined}>
              {signed(position.totalReturnCents)}
            </span>
          ) : null}
          {yearly === null ? null : <span className="row__gain">{aYear(yearly)}</span>}
        </>
      )}
      onOpen={onOpen}
    />
  )
}
