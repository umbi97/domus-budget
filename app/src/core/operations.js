// What an operation on an asset means, and which ones cannot be right.

import { oversells } from './portfolio.js';
import { unitPriceMicroCents } from './units.js';

export const INVESTMENT_KINDS = ['buy', 'sell', 'dividend', 'fee'];

// Classes whose position is one indivisible thing rather than a number of
// units: what you own is "the account", and its price is its whole value.
export const SINGLE_UNIT_CLASSES = new Set(['cash', 'property']);

export const isTracked = (asset) => !!asset && asset.quantity_tracked !== 0;

// Whether an operation of this kind moves units at all.
export const kindMovesUnits = (kind) => kind === 'buy' || kind === 'sell';

// Which way the cash goes, when the operation is put in the ledger as well.
// Paying a fee and buying leave the account; selling and being paid a dividend
// arrive in it.
export const CASH_DIRECTION = {
  buy: 'expense', fee: 'expense', sell: 'income', dividend: 'income',
};

// What one unit was exchanged at. A commission is paid on top of a purchase and
// out of a sale, so the market price is the cash net of it either way.
export function impliedUnitPrice({ kind, amountCents, feesCents, quantityMicro }) {
  if (!kindMovesUnits(kind) || !amountCents || !quantityMicro) return null;
  const net = kind === 'buy' ? amountCents - feesCents : amountCents + feesCents;
  return unitPriceMicroCents(net, quantityMicro);
}

// The sale that would no longer be covered if `operation` were saved in place of
// `existing`, or null.
//
// Changing an operation can break a different one: a purchase made smaller, or
// moved to another asset, leaves a later sale without its units. So both the
// asset it goes to and the one it came from are looked at. Records that were
// already oversold before are not held against an unrelated edit.
export function oversellCausedBy(operation, existing, operations, assets) {
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const others = operations.filter((op) => op.id !== operation.id);
  for (const assetId of new Set([operation.asset_id, existing?.asset_id])) {
    if (!isTracked(assetById.get(assetId))) continue;
    const kept = others.filter((op) => op.asset_id === assetId);
    const already = new Set(oversells(existing?.asset_id === assetId
      ? [...kept, existing] : kept).map(({ op }) => op.id));
    const caused = oversells(operation.asset_id === assetId
      ? [...kept, operation] : kept)
      .find(({ op }) => op === operation || !already.has(op.id));
    if (caused) return caused;
  }
  return null;
}
