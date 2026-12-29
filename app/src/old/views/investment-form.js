// Entry and editing for the three investment records: an asset, an operation
// on it, a price for it.
//
// Its own module rather than part of views/add.js, for the reason
// views/recurrences.js is its own: two screens open these forms — the fourth
// type on the Add screen and the buttons on the Investments screen — and add.js
// is already the longest view in the app. Importing it from either direction
// would also close a cycle, since add.js has to reach the operation form.

import {
  getLive, getById, putLocal, deviceId, rowMeta, getMeta, setMeta,
} from '../../core/db.js';
import { requestSync } from '../../core/sync.js';
import { getTaxonomy, getCategoryMeta } from '../../core/taxonomy.js';
// The list of classes is domain data, not interface: it lives beside the
// arithmetic that groups by it, and the palette order depends on it.
import { ASSET_CLASSES, findOversell } from '../../core/portfolio.js';
import {
  el, field, segmented, chipSelect, amountField, dateField, openSheet,
  validate, guardedSave,
} from '../components.js';
import {
  parseQuantity, parseUnitPrice, formatQuantityInput, formatUnitPriceInput,
  formatUnitPrice, formatQuantity, unitPriceMicroCents,
} from '../../core/units.js';
import { formatAmountInput } from '../../core/formula.js';
import {
  formatDate, nowIso, todayIso, toast, uuid, splitEqually,
} from '../../core/util.js';
import { t } from '../../core/i18n.js';

export const INVESTMENT_KINDS = ['buy', 'sell', 'dividend', 'fee'];

// Classes whose position is one indivisible thing rather than a number of
// units: what you own is "the account", and its price is its whole value.
const SINGLE_UNIT_CLASSES = new Set(['cash', 'property']);

export const assetClassLabel = (cls) => t(`assetClass.${cls || 'other'}`);

export const isTracked = (asset) => asset && asset.quantity_tracked !== 0;

// A holding is bought and sold and pays dividends; an account is paid into and
// taken out of and pays interest. Same four kinds, two vocabularies.
export function kindLabel(kind, tracked) {
  return t(tracked ? `invKind.${kind}` : `invKind.${kind}.single`);
}

// Whether an operation of this kind moves units at all.
export const kindMovesUnits = (kind) => kind === 'buy' || kind === 'sell';

const byOrder = (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
  || String(a.name).localeCompare(String(b.name));

export async function liveAssets() {
  return (await getLive('assets')).sort(byOrder);
}

// --- the operation form ---------------------------------------------------

/**
 * The buy/sell/dividend/fee form, as a card.
 *
 * existing — the operation being edited, or null for a new one.
 * options.assetId — preselects an asset (the Investments screen knows which).
 * options.closing — the form as the last step of closing that asset: a sale of
 *   `quantityMicro` for `amountCents`, both prefilled, the asset and the kind
 *   no longer a choice, and nothing at all a valid amount to have received.
 *
 * onSaved(message, { date }) — message is null when the caller has its own.
 */
export async function buildInvestmentForm(existing, onSaved, options = {}) {
  const [assets, users, taxonomy, catMeta] = await Promise.all([
    liveAssets(), getLive('users'), getTaxonomy(), getCategoryMeta(),
  ]);
  // A closed asset is not offered for new work, but editing its history has to
  // keep working — otherwise the row becomes uneditable the day it is closed.
  const choosable = assets.filter(
    (a) => !a.closed || a.id === existing?.asset_id,
  );

  const card = el('div', 'card');
  if (!choosable.length) {
    card.append(el('h2', 'card-title', t('investments.noAssets.title')));
    card.append(Object.assign(el('p', 'muted'), {
      textContent: t('investments.noAssets.body'),
    }));
    const link = el('a', 'btn btn-primary btn-block',
      t('investments.newAsset'));
    link.href = '#/investments';
    card.append(link);
    return card;
  }

  const state = {
    assetId: existing?.asset_id || options.assetId || choosable[0].id,
    kind: existing?.kind || (options.closing ? 'sell' : 'buy'),
  };
  const { closing } = options;
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const tracked = () => isTracked(assetById.get(state.assetId));

  const fAsset = field(t('invTx.asset'), chipSelect({
    options: choosable.map((a) => ({
      value: a.id,
      label: `${a.icon ? `${a.icon} ` : ''}${a.name}`,
    })),
    value: state.assetId,
    onChange: (v) => {
      state.assetId = v;
      drawKinds();
      syncVisibility();
    },
  }));

  // Rebuilt rather than relabelled when the asset changes: the four labels all
  // depend on the one flag, and `state.kind` carries across untouched.
  const kindHost = el('div');
  const drawKinds = () => {
    kindHost.innerHTML = '';
    kindHost.append(segmented(
      INVESTMENT_KINDS.map((k) => ({ value: k, label: kindLabel(k, tracked()) })),
      state.kind,
      (v) => { state.kind = v; syncVisibility(); },
    ));
  };
  const fKind = field(t('invTx.kind'), kindHost);

  const date = dateField(existing ? existing.date : todayIso());
  const fDate = field(t('invTx.date'), date);

  const quantity = el('input', 'input');
  quantity.type = 'text';
  quantity.inputMode = 'decimal';
  quantity.placeholder = t('invTx.quantityPlaceholder');
  const startQuantity = closing?.quantityMicro || existing?.quantity_micro;
  quantity.value = startQuantity ? formatQuantityInput(startQuantity) : '';
  const fQuantity = field(t('invTx.quantity'), quantity,
    t('invTx.quantityHint'));

  const startAmount = closing ? closing.amountCents : existing?.amount_cents;
  const amount = amountField(
    startAmount == null ? '' : formatAmountInput(startAmount),
  );
  const fAmount = closing
    ? field(t('investments.closing.amount'), amount,
      t('investments.closing.amountHint'))
    : field(t('invTx.amount'), amount, t('invTx.amountHint'));

  const fees = amountField(
    existing?.fees_cents ? formatAmountInput(existing.fees_cents) : '',
  );
  const fFees = field(t('invTx.fees'), fees, t('invTx.feesHint'));

  const notes = el('input', 'input');
  notes.type = 'text';
  notes.value = existing?.notes || '';
  const fNotes = field(t('common.notes'), notes);

  // The unit price is derived, never stored: showing it as it is typed is how
  // the family checks they entered the right two numbers.
  const preview = el('div', 'amount-preview');
  const drawPreview = () => {
    const cents = amount.getCents();
    const feeCents = fees.getCents() || 0;
    const qty = parseQuantity(quantity.value);
    if (!tracked() || !kindMovesUnits(state.kind) || !cents || !qty) {
      preview.textContent = '';
      return;
    }
    // A commission is paid on top of a purchase and out of a sale, so the
    // market price is the cash net of it either way.
    const net = state.kind === 'buy' ? cents - feeCents : cents + feeCents;
    preview.textContent = t('invTx.unitPricePreview', {
      price: formatUnitPrice(unitPriceMicroCents(net, qty)),
    });
  };
  for (const input of [amount.input, fees.input, quantity]) {
    input.addEventListener('input', drawPreview);
  }

  function syncVisibility() {
    const needsQuantity = tracked() && kindMovesUnits(state.kind);
    fQuantity.classList.toggle('hidden-block', !needsQuantity);
    fFees.classList.toggle('hidden-block', !kindMovesUnits(state.kind));
    drawPreview();
  }

  const cash = await buildCashLink(existing, users, taxonomy, catMeta);

  const save = el('button', 'btn btn-primary btn-block',
    closing ? t('investments.closeAsset')
      : existing ? t('common.save') : t('common.add'));
  save.type = 'button';

  if (!closing) card.append(fAsset, fKind);
  card.append(fDate, fQuantity, fAmount, preview, fFees, fNotes,
    cash.node, save);
  drawKinds();
  syncVisibility();

  guardedSave(save, async () => {
    const cents = amount.getCents();
    const needsQuantity = tracked() && kindMovesUnits(state.kind);
    const qty = parseQuantity(quantity.value);
    const ok = validate([
      [fDate, !!date.input.value, t('invTx.error.date')],
      [fAmount, cents !== null && (cents > 0 || (closing && cents === 0)),
        t('invTx.error.amount')],
      [fQuantity, !needsQuantity || (qty !== null && qty > 0),
        t('invTx.error.quantity')],
      [fFees, !kindMovesUnits(state.kind) || fees.getCents() !== null
        || !fees.input.value.trim(), t('invTx.error.fees')],
      ...cash.checks(),
    ]);
    if (!ok) return;

    const asset = assetById.get(state.assetId);
    const operation = {
      ...rowMeta(existing),
      asset_id: state.assetId,
      date: date.input.value,
      kind: state.kind,
      quantity_micro: needsQuantity ? qty : 0,
      amount_cents: cents,
      fees_cents: kindMovesUnits(state.kind) ? (fees.getCents() || 0) : 0,
      notes: notes.value.trim(),
      linked_transaction_id: null,
      device_id: await deviceId(),
    };

    const oversell = await oversellCausedBy(operation, existing, assetById);
    if (oversell) {
      validate([[needsQuantity ? fQuantity : fKind, false, t(
        oversell.op === operation
          ? 'invTx.error.oversell' : 'invTx.error.oversellLater', {
          held: formatQuantity(oversell.heldMicro),
          date: formatDate(oversell.op.date),
        },
      )]]);
      return;
    }

    // An account closed with nothing in it to take out: closing it is all there
    // is to record. Units, instead, always need the sale that removes them.
    if (cents > 0 || needsQuantity) {
      // Written first: the operation stores its id, and a movement whose
      // operation failed to save is easier to notice than the other way round.
      operation.linked_transaction_id = cents > 0 ? await cash.write({
        date: date.input.value,
        kind: state.kind,
        amountCents: cents,
        assetName: asset ? asset.name : '',
      }) : null;
      await putLocal('investment_transactions', operation);
      requestSync();
    }
    await onSaved(existing ? t('investments.operationSaved') : null,
      { date: date.input.value });
  });

  return card;
}

// The sale that would no longer be covered if `operation` were saved, or null.
//
// Changing an operation can break a different one: a purchase made smaller, or
// moved to another asset, leaves a later sale without its units. So both the
// asset it goes to and the one it came from are looked at. Records that were
// already oversold before are not held against an unrelated edit.
async function oversellCausedBy(operation, existing, assetById) {
  const others = (await getLive('investment_transactions'))
    .filter((op) => op.id !== operation.id);
  for (const assetId of new Set([operation.asset_id, existing?.asset_id])) {
    if (!isTracked(assetById.get(assetId))) continue;
    const kept = others.filter((op) => op.asset_id === assetId);
    const before = findOversell(existing?.asset_id === assetId
      ? [...kept, existing] : kept);
    const after = findOversell(operation.asset_id === assetId
      ? [...kept, operation] : kept);
    if (after && (!before || after.op === operation)) return after;
  }
  return null;
}

// --- the optional cash movement -------------------------------------------

// Which way the cash goes, when a movement is asked for. Paying a fee and
// buying leave the account; selling and being paid a dividend arrive in it.
const CASH_DIRECTION = {
  buy: 'expense', fee: 'expense', sell: 'income', dividend: 'income',
};

// Remembered per budget, like the recurrence memos: whichever category the
// family used last for this is almost certainly the one they want again.
const CASH_CATEGORY_MEMO = 'invest:cashCategory';

/**
 * The "record this as a movement too" block.
 *
 * Buying a fund is not an expense — it is money moving from one place it is
 * held to another — so nothing in the investment ledger reaches the income and
 * expense figures on its own. But the cash really did leave the current
 * account, and a household that tracks that wants the movement as well. So it
 * is offered, per operation, and writes an ordinary `transactions` row.
 *
 * The link is a pointer, not a cascade. Editing the operation afterwards leaves
 * the movement exactly as it was, and an operation that already has one is not
 * offered a second: two devices editing the two sides of a pair offline would
 * fight under last-write-wins, and the loser would be a number in somebody's
 * balance. Deleting is the one place they travel together, and that is
 * undoable — see buildDeleteOperation in views/investments.js.
 */
async function buildCashLink(existing, users, taxonomy, catMeta) {
  const node = el('div');

  // Already recorded: stated, not offered again.
  if (existing?.linked_transaction_id) {
    node.append(Object.assign(el('p', 'muted small'), {
      textContent: t('invTx.alreadyLinked'),
    }));
    return { node, checks: () => [], write: async () => existing.linked_transaction_id };
  }

  // No members, no shares, and a transaction without shares is refused by the
  // server. Nothing to offer until somebody is in the household.
  if (!users.length || !Object.keys(taxonomy).length) {
    return { node, checks: () => [], write: async () => null };
  }

  const remembered = await getMeta(CASH_CATEGORY_MEMO);
  const state = {
    on: false,
    category: remembered?.category && taxonomy[remembered.category]
      ? remembered.category : null,
    subcategory: null,
    userIds: users.map((u) => u.id),
  };
  if (state.category && remembered.subcategory
      && taxonomy[state.category].includes(remembered.subcategory)) {
    state.subcategory = remembered.subcategory;
  }

  const details = el('div', 'hidden-block');

  const toggle = el('label', 'check-row');
  const box = el('input');
  box.type = 'checkbox';
  box.addEventListener('change', () => {
    state.on = box.checked;
    details.classList.toggle('hidden-block', !state.on);
  });
  toggle.append(box, document.createTextNode(t('invTx.alsoMovement')));

  const subcatHost = el('div');
  let fSubcat = null;
  const drawSubcats = () => {
    subcatHost.innerHTML = '';
    fSubcat = null;
    if (!state.category) return;
    fSubcat = field(t('add.subcategory'), chipSelect({
      options: taxonomy[state.category].map((s) => ({ value: s, label: s })),
      value: state.subcategory,
      onChange: (v) => {
        state.subcategory = v;
        fSubcat.clearError();
      },
    }));
    subcatHost.append(fSubcat);
  };

  const fCategory = field(t('add.category'), chipSelect({
    options: Object.keys(taxonomy).map((c) => ({
      value: c, label: c, icon: catMeta.get(c)?.icon,
    })),
    value: state.category,
    onChange: (v) => {
      state.category = v;
      state.subcategory = null;
      fCategory.clearError();
      drawSubcats();
    },
  }));

  const fPeople = field(t('add.person'), chipSelect({
    options: users.map((u) => ({ value: u.id, label: u.name })),
    multi: true,
    value: state.userIds,
    onChange: (v) => {
      state.userIds = v;
      fPeople.clearError();
    },
  }), t('add.peopleHint'));

  details.append(fCategory, subcatHost, fPeople);
  drawSubcats();
  node.append(toggle, details, Object.assign(el('p', 'field-hint'), {
    textContent: t('invTx.alsoMovement.hint'),
  }));

  return {
    node,
    checks: () => (state.on ? [
      [fCategory, !!state.category, t('add.error.category')],
      [fSubcat, !!state.subcategory, t('add.error.subcategory')],
      [fPeople, state.userIds.length > 0, t('add.error.people')],
    ] : []),
    write: async ({ date, kind, amountCents, assetName }) => {
      if (!state.on) return null;
      const id = uuid();
      await putLocal('transactions', {
        id,
        created_at: nowIso(),
        updated_at: nowIso(),
        deleted: 0,
        date,
        amount_cents: amountCents,
        direction: CASH_DIRECTION[kind],
        subject: assetName,
        description: t('invTx.movementDescription', {
          kind: kindLabel(kind, true),
        }),
        category: state.category,
        subcategory: state.subcategory,
        shares: splitEqually(amountCents, state.userIds),
        device_id: await deviceId(),
      });
      await setMeta(CASH_CATEGORY_MEMO, {
        category: state.category, subcategory: state.subcategory,
      });
      return id;
    },
  };
}

// --- the asset sheet ------------------------------------------------------

// asset — the row being edited, or null to create one.
export async function openAssetSheet(asset, onSaved) {
  const [users, assets] = await Promise.all([getLive('users'), liveAssets()]);
  const content = el('div');

  const initialClass = asset?.asset_class || 'etf';
  const state = {
    assetClass: initialClass,
    userId: asset?.user_id || '',
    // A new asset takes the default its class implies; an existing one keeps
    // whatever it was saved with, because its operations were entered under it.
    tracked: asset ? isTracked(asset) : !SINGLE_UNIT_CLASSES.has(initialClass),
  };

  const name = el('input', 'input');
  name.type = 'text';
  name.value = asset?.name || '';
  const fName = field(t('common.name'), name);

  const symbol = el('input', 'input');
  symbol.type = 'text';
  symbol.value = asset?.symbol || '';
  symbol.placeholder = t('asset.symbolPlaceholder');
  const fSymbol = field(t('asset.symbol'), symbol, t('asset.symbolHint'));

  const trackedHost = el('div');
  const drawTracked = () => {
    trackedHost.innerHTML = '';
    trackedHost.append(segmented(
      [
        { value: 'units', label: t('asset.tracked.units') },
        { value: 'single', label: t('asset.tracked.single') },
      ],
      state.tracked ? 'units' : 'single',
      (v) => { state.tracked = v === 'units'; },
    ));
  };
  const fTracked = field(t('asset.tracked'), trackedHost,
    t('asset.tracked.hint'));

  const fClass = field(t('asset.class'), chipSelect({
    options: ASSET_CLASSES.map((c) => ({ value: c, label: assetClassLabel(c) })),
    value: state.assetClass,
    onChange: (v) => {
      state.assetClass = v;
      // Only a suggestion, and only while creating: changing the class of an
      // asset that already has operations must not silently redefine what its
      // quantities meant.
      if (!asset) {
        state.tracked = !SINGLE_UNIT_CLASSES.has(v);
        drawTracked();
      }
    },
  }));

  const account = el('input', 'input');
  account.type = 'text';
  account.value = asset?.account || '';
  account.placeholder = t('asset.accountPlaceholder');
  const fAccount = field(t('asset.account'), account);

  const fOwner = field(t('asset.owner'), chipSelect({
    options: [{ value: '', label: t('asset.owner.household') }].concat(
      users.map((u) => ({ value: u.id, label: u.name })),
    ),
    value: state.userId,
    onChange: (v) => { state.userId = v; },
  }), t('asset.owner.hint'));

  const icon = el('input', 'input');
  icon.type = 'text';
  icon.maxLength = 4;
  icon.value = asset?.icon || '';
  icon.placeholder = '📈';
  const fIcon = field(t('asset.icon'), icon);

  const notes = el('input', 'input');
  notes.type = 'text';
  notes.value = asset?.notes || '';
  const fNotes = field(t('common.notes'), notes);

  content.append(fName, fSymbol, fClass, fTracked, fAccount, fOwner, fIcon,
    fNotes);
  drawTracked();

  const save = el('button', 'btn btn-primary btn-block',
    asset ? t('common.save') : t('common.add'));
  save.type = 'button';
  content.append(save);

  const sheet = openSheet(asset ? asset.name : t('investments.newAsset'),
    content);

  guardedSave(save, async () => {
    if (!validate([[fName, !!name.value.trim(), t('asset.error.name')]])) return;
    await putLocal('assets', {
      ...rowMeta(asset),
      name: name.value.trim(),
      symbol: symbol.value.trim(),
      asset_class: state.assetClass,
      account: account.value.trim(),
      user_id: state.userId,
      quantity_tracked: state.tracked ? 1 : 0,
      icon: icon.value.trim(),
      // Appended, and the slot follows the asset from then on (portfolio.js
      // assetSlot), the same way a category keeps its colour.
      sort_order: asset
        ? asset.sort_order
        : Math.max(-1, ...assets.map((a) => a.sort_order || 0)) + 1,
      notes: notes.value.trim(),
      closed: asset?.closed || 0,
      device_id: await deviceId(),
    });
    requestSync();
    toast(t('investments.assetSaved'));
    sheet.close();
    onSaved();
  });

  return sheet;
}

// --- the price sheet ------------------------------------------------------

// One price per asset per day, and the id says so: `<asset_id>:<date>`. Two
// devices recording the same day offline converge under last-write-wins rather
// than colliding, which is why there is no conflict banner here.
function valuationId(assetId, date) {
  return `${assetId}:${date}`;
}

// Not rowMeta: it mints a uuid for a row that does not exist yet, and the id of
// a price is the asset and the day, always. So a second price for a day replaces
// the first, however either of them got there.
export async function saveValuation(assetId, date, microCents, source) {
  const id = valuationId(assetId, date);
  const found = await getById('valuations', id);
  await putLocal('valuations', {
    id,
    created_at: found ? found.created_at : nowIso(),
    updated_at: nowIso(),
    deleted: 0,
    asset_id: assetId,
    date,
    unit_price_micro_cents: microCents,
    source,
    device_id: await deviceId(),
  });
  requestSync();
}

export async function openValuationSheet(asset, onSaved) {
  const existingRows = (await getLive('valuations'))
    .filter((v) => v.asset_id === asset.id);
  const tracked = isTracked(asset);
  const content = el('div');

  const date = dateField(todayIso());
  const fDate = field(t('valuation.date'), date);

  const price = el('input', 'input');
  price.type = 'text';
  price.inputMode = 'decimal';
  const fPrice = field(
    tracked ? t('valuation.unitPrice') : t('valuation.totalValue'),
    price,
    tracked ? t('valuation.unitPrice.hint') : t('valuation.totalValue.hint'),
  );

  // Editing a day that already has a price fills it in rather than looking
  // like a blank slate that will overwrite it silently.
  const prefill = () => {
    const found = existingRows.find((v) => v.date === date.input.value);
    price.value = found
      ? formatUnitPriceInput(found.unit_price_micro_cents) : '';
  };
  date.input.addEventListener('change', prefill);
  prefill();

  const save = el('button', 'btn btn-primary btn-block', t('common.save'));
  save.type = 'button';
  content.append(fDate, fPrice, save);

  const sheet = openSheet(t('valuation.title', { name: asset.name }), content);

  guardedSave(save, async () => {
    const micro = parseUnitPrice(price.value);
    const ok = validate([
      [fDate, !!date.input.value, t('invTx.error.date')],
      [fPrice, micro !== null, t('valuation.error.price')],
    ]);
    if (!ok) return;
    await saveValuation(asset.id, date.input.value, micro, 'manual');
    toast(t('valuation.saved'));
    sheet.close();
    onSaved();
  });

  return sheet;
}

// Shown wherever a price is presented: how old it is, and whether it was typed
// in or fetched. A manual figure nobody has refreshed must not look like today's.
export function priceNote(position) {
  if (!position.priced) return t('investments.unpriced');
  return t(position.stale ? 'investments.priceStale' : 'investments.priceAsOf', {
    date: formatDate(position.priceDate),
  });
}
