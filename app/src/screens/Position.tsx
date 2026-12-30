import { useState, type ReactNode } from 'react'
import { t } from '../core/i18n.js'
import { isTracked } from '../core/operations.js'
import { buildPositions } from '../core/portfolio.js'
import { formatQuantity, formatUnitPrice } from '../core/units.js'
import { formatDate, formatMoney } from '../core/util.js'
import { yearlyReturn } from '../core/yearly.js'
import { RowLine } from '../components/RowLine'
import type { IconName } from '../components/Icon'
import { Button, Dialog, Glyph, Panel, RowStatus, Stamp } from '../components/ui'
import { AssetSheet, PriceSheet } from '../forms/Asset'
import { EntryEditor } from '../forms/EntryEditor'
import { OperationForm } from '../forms/Operation'
import { assetClassLabel, kindLabel, signed, signedPercent } from '../lib/labels'
import { useCanEdit } from '../state/budget'
import { closeAsset, reopenAsset } from '../state/portfolio'
import { put, useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { Asset, Operation, OperationKind } from '../state/types'
import { ValueOverTime } from './ValueOverTime'

export interface Position {
  asset: Asset
  tracked: boolean
  held: boolean
  quantityMicro: number
  costBasisCents: number
  oversoldMicro: number
  valueCents: number
  unrealizedCents: number
  realizedCents: number
  incomeCents: number
  tradeFeesCents: number
  chargesCents: number
  totalReturnCents: number
  unitPriceMicroCents: number
  priceDate: string | null
  priced: boolean
  stale: boolean
  operations: Operation[]
}

const DRAWN: Record<OperationKind, IconName> = {
  buy: 'plus', sell: 'minus', dividend: 'note', fee: 'receipt',
}

const priceNote = ({ priced, stale, priceDate }: Position) => (
  priced ? t(stale ? 'investments.priceStale' : 'investments.priceAsOf', { date: formatDate(priceDate) })
    : t('investments.unpriced'))

/** One position, in full. What is opened from here opens on top of it, and comes
    back to figures that already count what was just saved. */
export function PositionSheet({ assetId, onClose }: { assetId: string; onClose: () => void }) {
  const { assets, users, investment_transactions: operations, valuations } = useReplica()
  const editable = useCanEdit()
  const [over, setOver] = useState<'operation' | 'price' | 'asset' | 'closing' | Operation | null>(null)
  const asset = assets.find((one) => one.id === assetId)
  // Deleted under us, by another device.
  if (!asset) return null
  const [position] = buildPositions([asset], operations, valuations) as Position[]
  const tracked = isTracked(asset)
  const back = () => setOver(null)

  const facts: [string, ReactNode][] = [
    [t('investments.value'), <strong>{formatMoney(position.valueCents)}</strong>],
    [t('investments.invested'), formatMoney(position.costBasisCents)],
  ]
  if (position.quantityMicro && tracked) {
    facts.push([t('investments.held'), t('investments.units', { quantity: formatQuantity(position.quantityMicro) })])
    if (position.priced) facts.push([t('valuation.unitPrice'), formatUnitPrice(position.unitPriceMicroCents)])
  }
  if (position.priced) facts.push([t('investments.unrealized'), signed(position.unrealizedCents)])
  if (position.realizedCents) facts.push([t('investments.realized'), signed(position.realizedCents)])
  if (position.incomeCents) facts.push([t('investments.income'), formatMoney(position.incomeCents)])
  const fees = position.tradeFeesCents + position.chargesCents
  if (fees) facts.push([t('investments.fees'), formatMoney(fees)])
  facts.push([t('investments.gain'), <strong>{signed(position.totalReturnCents)}</strong>])
  const { rate, missing } = yearlyReturn([position], valuations)
  if (rate !== null) facts.push([t('investments.yearly'), signedPercent(rate)])
  else if (missing) {
    facts.push([t('investments.yearly'), (
      <span className="quiet">
        {t(missing === 'price' ? 'investments.yearly.needsPrice' : 'investments.yearly.tooSoon')}
      </span>
    )])
  }

  return (
    <Dialog title={asset.name} onClose={onClose}>
      <div className="stack">
        <p className="budget__marks">
          <Stamp>{assetClassLabel(asset.asset_class)}</Stamp>
          {asset.closed ? <Stamp>{t('investments.closedBadge')}</Stamp> : null}
          <span className="quiet">
            {[
              asset.symbol, asset.account,
              users.find((user) => user.id === asset.user_id)?.name ?? t('asset.owner.household'),
            ].filter(Boolean).join(' · ')}
          </span>
        </p>
        {asset.notes ? <p className="prose">{asset.notes}</p> : null}

        <dl className="facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="legend">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {position.held ? <p className="quiet">{priceNote(position)}</p> : null}
        {position.oversoldMicro ? (
          <p className="notice" role="alert">
            {t('investments.oversold', { quantity: formatQuantity(position.oversoldMicro) })}
          </p>
        ) : null}

        {editable ? (
          <div className="acts">
            {asset.closed ? null : (
              <Button variant="primary" icon="plus" onClick={() => setOver('operation')}>
                {t('investments.newOperation')}
              </Button>
            )}
            <Button onClick={() => setOver('price')}>{t('investments.updatePrice')}</Button>
            <Button icon="edit" onClick={() => setOver('asset')}>{t('investments.editAsset')}</Button>
          </div>
        ) : null}

        <ValueOverTime assets={[asset]} />

        <Panel title={t('investments.operations')}>
          {position.operations.length ? (
            <ul>
              {position.operations.slice().reverse().map((operation) => (
                <li key={operation.id}>
                  <RowLine
                    glyph={<Glyph name={DRAWN[operation.kind]} income={operation.kind === 'dividend'} />}
                    title={kindLabel(operation.kind, tracked)}
                    marks={(
                      <>
                        <RowStatus row={operation} />
                        {operation.linked_transaction_id ? <Stamp>{t('investments.linked')}</Stamp> : null}
                      </>
                    )}
                    sub={(
                      <span className="row__text">
                        {[
                          formatDate(operation.date),
                          tracked && operation.quantity_micro
                            ? t('investments.units', { quantity: formatQuantity(operation.quantity_micro) }) : null,
                          operation.notes,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    right={<span className="amount">{formatMoney(operation.amount_cents)}</span>}
                    onOpen={() => setOver(operation)}
                  />
                </li>
              ))}
            </ul>
          ) : <p className="panel--pad quiet">{t('investments.noOperations')}</p>}
        </Panel>

        {editable ? <State position={position} onClosing={() => setOver('closing')} onDeleted={onClose} /> : null}
      </div>

      {over === 'asset' ? <AssetSheet asset={asset} onClose={back} /> : null}
      {over === 'price' ? <PriceSheet asset={asset} onClose={back} /> : null}
      {over === 'operation' ? (
        <Dialog title={t('investments.newOperation')} onClose={back}>
          <OperationForm
            assetId={asset.id}
            onSaved={(message) => {
              toast(message)
              back()
            }}
          />
        </Dialog>
      ) : null}
      {over === 'closing' ? <ClosingSheet position={position} onClose={back} /> : null}
      {over && typeof over === 'object' ? (
        <EntryEditor entry={{ table: 'investment_transactions', row: over }} onClose={back} />
      ) : null}
    </Dialog>
  )
}

/** Closing keeps the history and takes the asset out of the portfolio. With
    something still in it, that means saying first what came out of it. Deleting
    is offered only while there is nothing to lose. */
function State({ position, onClosing, onDeleted }: {
  position: Position
  onClosing: () => void
  onDeleted: () => void
}) {
  const { valuations } = useReplica()
  const { asset, held, operations } = position
  const turn = async () => {
    if (asset.closed) {
      await reopenAsset(asset, valuations)
      toast(t('investments.reopened'))
    } else if (held) onClosing()
    else {
      await closeAsset(asset)
      toast(t('investments.closed'))
    }
  }
  const remove = async () => {
    onDeleted()
    await put('assets', { ...asset, deleted: 1 })
    toast(t('investments.assetDeleted'), 'ok', {
      label: t('common.undo'), fn: () => put('assets', { ...asset, deleted: 0 }),
    })
  }
  return (
    <div className="form__danger stack stack--close">
      <div className="acts">
        <Button onClick={turn}>
          {t(asset.closed ? 'investments.reopenAsset' : 'investments.closeAsset')}
        </Button>
        <Button variant="danger" icon="trash" disabled={operations.length > 0} onClick={remove}>
          {t('investments.deleteAsset')}
        </Button>
      </div>
      <p className="field-hint">{t('investments.closeAsset.hint')}</p>
      {operations.length ? (
        <p className="field-hint">{t('investments.deleteAsset.blocked', { count: operations.length })}</p>
      ) : null}
    </div>
  )
}

/** The last thing that happens to an asset: everything in it comes out. The same
    form as any other sale or withdrawal, filled in with all that is left, so the
    commission and the entry in the ledger are offered here as well. */
function ClosingSheet({ position, onClose }: { position: Position; onClose: () => void }) {
  const { asset, tracked, quantityMicro, valueCents, priceDate } = position
  return (
    <Dialog title={t('investments.closing.title', { name: asset.name })} onClose={onClose}>
      <div className="stack">
        <p className="prose">{t('investments.closing.body')}</p>
        <OperationForm
          assetId={asset.id}
          closing={{ quantityMicro: tracked ? quantityMicro : 0, amountCents: valueCents }}
          onSaved={async (_, date) => {
            await closeAsset(asset, { date, lastPrice: priceDate })
            toast(t('investments.closed'))
            onClose()
          }}
        />
      </div>
    </Dialog>
  )
}
