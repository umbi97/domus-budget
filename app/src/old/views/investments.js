// Investments: what the household holds, what it cost, what it is worth.
//
// The second ledger. It is kept apart from the cash one on purpose: buying a
// fund is not an expense, it is money moving from one place it is held to
// another, so nothing here reaches buildFlows in views/stats.js and the income,
// expense and balance figures on that screen are exactly what they were. When
// an operation should *also* appear as a movement, the family says so on the
// form and an ordinary transaction row is written alongside it.
//
// All of the arithmetic lives in js/portfolio.js, which has tests. This file
// only arranges the results.

import { getLive, canEdit, putLocal, deviceId, getById } from '../../core/db.js';
import { requestSync } from '../../core/sync.js';
import { el, field, openSheet, guardedSave } from '../components.js';
import { fetchQuotes, DISABLED } from '../../core/quotes.js';
import { donut, multiLine, palette } from '../charts.js';
import { bucketKeysBetween, bucketLabel } from '../../core/buckets.js';
import {
  buildPositions, portfolioTotals, allocationByClass, valueSeries,
  assetClassSlot,
} from '../../core/portfolio.js';
import { formatQuantity, formatUnitPrice, formatUnitPriceInput } from '../../core/units.js';
import {
  formatMoney, formatDate, formatPercent, escapeHtml, todayIso, toast, nowIso,
} from '../../core/util.js';
import { t, getLocale, getCurrency } from '../../core/i18n.js';
import {
  buildInvestmentForm, openAssetSheet, openValuationSheet, assetClassLabel,
  kindLabel, isTracked, priceNote, saveValuation,
} from './investment-form.js';

const state = {
  userId: '',            // '' = the whole household
  granularity: 'month',
  showClosed: false,
};

const axisFmt = new Intl.NumberFormat(getLocale(), {
  notation: 'compact', maximumFractionDigits: 1,
});
const FMT = {
  axis: (cents) => axisFmt.format(cents / 100),
  value: (cents) => formatMoney(cents),
};

export async function renderInvestments(container, redraw) {
  const [assets, txs, valuations, users, editable] = await Promise.all([
    getLive('assets'), getLive('investment_transactions'),
    getLive('valuations'), getLive('users'), canEdit(),
  ]);

  if (!assets.length) {
    container.append(buildEmptyState(editable, redraw));
    return;
  }

  const positions = buildPositions(assets, txs, valuations,
    { userId: state.userId });
  // A closed asset with nothing left in it is history: out of the list unless
  // asked for. A closed one still holding something stays visible regardless —
  // hiding money because a flag was set would be the worse surprise. Closing
  // asks what came out of it (openClosingSheet), so that is an asset closed by
  // an earlier version, or paid into since.
  const shown = positions.filter(
    (p) => state.showClosed || !p.asset.closed || p.held,
  );
  // Every position, whatever the list is showing: what a closed fund earned was
  // earned, and a total must not change because a box was ticked.
  const totals = portfolioTotals(positions);

  container.append(buildControls(users, positions, redraw));
  container.append(buildTiles(totals));
  const note = buildHonestyNote(totals);
  if (note) container.append(note);

  const allocation = allocationByClass(positions);
  if (allocation.length) {
    container.append(el('h2', 'section-title', t('investments.allocation')));
    container.append(buildAllocationCard(allocation, totals));
  }

  container.append(el('h2', 'section-title', t('investments.positions')));
  container.append(buildPositionsCard(shown, editable, redraw));

  const series = buildSeries(assets, txs, valuations);
  if (series && series.length > 1) {
    container.append(el('h2', 'section-title', t('investments.overTime')));
    container.append(buildTrendCard(series));
  }

  if (editable) container.append(buildActions(shown, redraw));
}

// --- empty and read-only --------------------------------------------------

function buildEmptyState(editable, redraw) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', t('investments.empty.title')));
  card.append(Object.assign(el('p', 'muted'), {
    textContent: t(editable
      ? 'investments.empty.body' : 'investments.empty.readOnly'),
  }));
  if (editable) {
    const add = el('button', 'btn btn-primary btn-block',
      t('investments.newAsset'));
    add.type = 'button';
    add.addEventListener('click', () => openAssetSheet(null, redraw));
    card.append(add);
  }
  return card;
}

// --- controls -------------------------------------------------------------

function buildControls(users, positions, redraw) {
  const card = el('div', 'card');
  const userSel = el('select', 'input');
  for (const option of [{ id: '', name: t('stats.user.everyone') }]
    .concat(users)) {
    const node = el('option', '', option.name);
    node.value = option.id;
    if (option.id === state.userId) node.selected = true;
    userSel.append(node);
  }
  userSel.addEventListener('change', () => {
    state.userId = userSel.value;
    redraw();
  });
  card.append(field(t('investments.owner.label'), userSel));

  // Only offered once there is something to reveal.
  const closed = positions.filter((p) => p.asset.closed && !p.held);
  if (closed.length) {
    const toggle = el('label', 'check-row');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = state.showClosed;
    box.addEventListener('change', () => {
      state.showClosed = box.checked;
      redraw();
    });
    toggle.append(box, document.createTextNode(
      t('investments.showClosed', { count: closed.length }),
    ));
    card.append(toggle);
  }
  return card;
}

// --- the three tiles ------------------------------------------------------

function buildTiles(totals) {
  const tiles = el('div', 'tiles');
  tiles.append(
    tile(t('investments.value'), totals.valueCents, null, null),
    tile(t('investments.invested'), totals.costBasisCents, null, null),
    tile(t('investments.gain'), totals.totalReturnCents,
      totals.totalReturnCents > 0 ? 'income'
        : totals.totalReturnCents < 0 ? 'expense' : null,
      returnRatio(totals)),
  );
  return tiles;
}

function tile(label, cents, kind, extra) {
  const box = el('div', 'tile');
  box.append(el('div', 'tile-label', label));
  box.append(el('div', `tile-value ${kind || ''}`, formatMoney(cents)));
  if (extra) box.append(extra);
  return box;
}

// The gain as a percentage, with the amount it is a percentage of beside it:
// without that, nobody could check it.
function returnRatio(totals) {
  const ratio = totals.returnRatio;
  if (ratio === null) return null;
  const node = el('div', 'tile-delta');
  node.textContent = t('investments.gainRatio', {
    percent: formatPercent(ratio),
    amount: formatMoney(totals.peakContributedCents),
  });
  node.classList.add(ratio > 0.0005 ? 'up' : ratio < -0.0005 ? 'down' : 'flat');
  return node;
}

// A total built partly out of prices nobody has refreshed says so, rather than
// presenting itself as today's.
function buildHonestyNote(totals) {
  const parts = [];
  if (totals.unpricedCount) {
    parts.push(t('investments.note.unpriced', { count: totals.unpricedCount }));
  }
  if (totals.staleCount) {
    parts.push(t('investments.note.stale', { count: totals.staleCount }));
  }
  if (totals.oversoldCount) {
    parts.push(t('investments.note.oversold', { count: totals.oversoldCount }));
  }
  if (!parts.length) return null;
  return Object.assign(el('p', 'muted small'), {
    textContent: parts.join(' · '),
  });
}

// --- allocation -----------------------------------------------------------

function buildAllocationCard(allocation, totals) {
  const P = palette();
  const card = el('div', 'card');
  // Colour by class, not by rank: sorted largest-first means the ranks move,
  // and a slice that changes colour because another one grew reads as a
  // different thing entirely.
  const colorFor = (slice) => P.slots[assetClassSlot(slice.assetClass)];
  const items = allocation.map((slice) => ({
    name: assetClassLabel(slice.assetClass),
    value: slice.valueCents,
    fmtValue: formatMoney(slice.valueCents),
    color: colorFor(slice),
  }));

  const layout = el('div', 'donut-layout');
  const host = el('div', 'donut-host');
  host.append(donut(items, t('investments.value'),
    formatMoney(totals.valueCents)));
  layout.append(host);

  const legend = el('div', 'legend');
  for (const slice of allocation) {
    const item = el('span', 'legend-item');
    const swatch = el('span', 'legend-swatch');
    // Inline style, not a class: the palette is a run-time value, and the CSP
    // forbids inline style attributes in markup.
    swatch.style.background = colorFor(slice);
    item.append(swatch, document.createTextNode(
      `${assetClassLabel(slice.assetClass)} · ${formatPercent(slice.share)}`,
    ));
    legend.append(item);
  }
  layout.append(legend);
  card.append(layout, buildAllocationTable(allocation));
  return card;
}

function buildAllocationTable(allocation) {
  const details = el('details');
  details.style.marginTop = '10px';
  const summary = el('summary', 'muted small', t('stats.showTable'));
  summary.style.cursor = 'pointer';
  const scroll = el('div', 'table-scroll');
  const table = el('table', 'stat-table');
  table.innerHTML =
    `<thead><tr><th>${escapeHtml(t('investments.col.class'))}</th>`
    + `<th class="num">${escapeHtml(t('investments.value'))}</th>`
    + `<th class="num">${escapeHtml(t('investments.col.share'))}</th></tr></thead>`;
  const tbody = el('tbody');
  for (const slice of allocation) {
    const tr = el('tr');
    tr.innerHTML =
      `<td>${escapeHtml(assetClassLabel(slice.assetClass))}</td>`
      + `<td class="num">${formatMoney(slice.valueCents)}</td>`
      + `<td class="num">${escapeHtml(formatPercent(slice.share))}</td>`;
    tbody.append(tr);
  }
  table.append(tbody);
  scroll.append(table);
  details.append(summary, scroll);
  return details;
}

// --- positions ------------------------------------------------------------

function buildPositionsCard(positions, editable, redraw) {
  const card = el('div', 'card');
  if (!positions.length) {
    card.append(Object.assign(el('p', 'muted small'), {
      textContent: t('investments.noPositions'),
    }));
    return card;
  }
  const sorted = positions.slice()
    .sort((a, b) => b.valueCents - a.valueCents);
  for (const position of sorted) {
    card.append(buildPositionRow(position, editable, redraw));
  }
  return card;
}

function buildPositionRow(position, editable, redraw) {
  const { asset } = position;
  const row = el('div', 'row-card');
  const icon = el('div', 'row-icon');
  icon.textContent = asset.icon || '📈';

  const main = el('div', 'row-main');
  const title = el('div', 'row-title');
  title.textContent = asset.name;
  const sub = el('div', 'row-sub');
  sub.textContent = [
    assetClassLabel(asset.asset_class),
    isTracked(asset) && position.quantityMicro
      ? t('investments.units', {
        quantity: formatQuantity(position.quantityMicro),
      })
      : null,
    asset.account,
    position.priced ? formatUnitPrice(position.unitPriceMicroCents) : null,
  ].filter(Boolean).join(' · ');
  main.append(title, sub);

  const right = el('div');
  right.style.textAlign = 'right';
  const value = el('div', 'row-amount');
  value.textContent = formatMoney(position.valueCents);
  right.append(value);

  // The same gain as in the summary, so that the list adds up to it. Without a
  // price there is none to speak of, unless a sale or a dividend brought one.
  if ((position.priced && position.held) || position.totalReturnCents) {
    const gain = el('div', 'row-gain');
    gain.textContent = signed(position.totalReturnCents);
    gain.classList.add(position.totalReturnCents >= 0 ? 'income' : 'expense');
    right.append(gain);
  }
  if (position.held && (!position.priced || position.stale)) {
    right.append(badge(priceNote(position),
      position.priced ? 'stale' : 'unpriced'));
  }
  if (position.oversoldMicro) {
    right.append(badge(t('investments.oversoldBadge'), 'unpriced'));
  }
  if (asset.closed) {
    right.append(badge(t('investments.closedBadge'), 'closed'));
  }

  row.append(icon, main, right);
  if (!editable) {
    row.classList.add('row-static');   // no affordance for what cannot happen
    return row;
  }
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  const open = () => openPositionSheet(position, redraw);
  row.addEventListener('click', open);
  row.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  });
  return row;
}

function badge(text, kind) {
  const node = el('span', `row-badge ${kind}`);
  node.textContent = text;
  return node;
}

const signed = (cents) => (cents > 0 ? `+ ${formatMoney(cents)}`
  : cents < 0 ? `− ${formatMoney(Math.abs(cents))}` : formatMoney(0));

// --- one position, in full ------------------------------------------------

function openPositionSheet(position, redraw) {
  const { asset } = position;
  const content = el('div');
  const sheet = openSheet(asset.name, content, { onClose: redraw });

  content.append(buildPositionFigures(position));

  const actions = el('div', 'form-actions');
  const addOp = el('button', 'btn btn-primary', t('investments.newOperation'));
  addOp.type = 'button';
  addOp.addEventListener('click', () => {
    sheet.close();
    openOperationSheet(null, { assetId: asset.id }, redraw);
  });
  const setPrice = el('button', 'btn btn-secondary',
    t('investments.updatePrice'));
  setPrice.type = 'button';
  setPrice.addEventListener('click', () => {
    sheet.close();
    openValuationSheet(asset, redraw);
  });
  const editAsset = el('button', 'btn btn-ghost', t('investments.editAsset'));
  editAsset.type = 'button';
  editAsset.addEventListener('click', () => {
    sheet.close();
    openAssetSheet(asset, redraw);
  });
  actions.append(addOp, setPrice, editAsset);
  content.append(actions);

  content.append(el('h3', 'section-title', t('investments.operations')));
  content.append(buildOperationsList(position, redraw, sheet));
  content.append(buildAssetStateActions(position, redraw, sheet));
}

function buildPositionFigures(position) {
  const rows = [
    [t('investments.value'), formatMoney(position.valueCents)],
    [t('investments.invested'), formatMoney(position.costBasisCents)],
  ];
  if (position.priced) {
    rows.push([t('investments.unrealized'),
      signed(position.unrealizedCents)]);
  }
  if (position.realizedCents) {
    rows.push([t('investments.realized'), signed(position.realizedCents)]);
  }
  if (position.incomeCents) {
    rows.push([t('investments.income'), formatMoney(position.incomeCents)]);
  }
  if (position.tradeFeesCents || position.chargesCents) {
    rows.push([t('investments.fees'),
      formatMoney(position.tradeFeesCents + position.chargesCents)]);
  }
  rows.push([t('investments.gain'), signed(position.totalReturnCents)]);

  const host = el('div');
  for (const [label, value] of rows) {
    const strip = el('div', 'summary-strip');
    strip.style.marginBottom = '6px';
    strip.innerHTML = `<span>${escapeHtml(label)}</span>`
      + `<strong>${escapeHtml(value)}</strong>`;
    host.append(strip);
  }
  if (position.oversoldMicro) {
    host.append(el('p', 'banner', t('investments.oversold', {
      quantity: formatQuantity(position.oversoldMicro),
    })));
  }
  if (position.held) {
    host.append(Object.assign(el('p', 'muted small'), {
      textContent: priceNote(position),
    }));
  }
  return host;
}

function buildOperationsList(position, redraw, parentSheet) {
  const host = el('div');
  if (!position.operations.length) {
    host.append(Object.assign(el('p', 'muted small'), {
      textContent: t('investments.noOperations'),
    }));
    return host;
  }
  const tracked = isTracked(position.asset);
  for (const op of position.operations.slice().reverse()) {
    const row = el('div', 'row-card');
    const main = el('div', 'row-main');
    main.append(
      Object.assign(el('div', 'row-title'), {
        textContent: kindLabel(op.kind, tracked),
      }),
      Object.assign(el('div', 'row-sub'), {
        textContent: [
          formatDate(op.date),
          tracked && op.quantity_micro
            ? t('investments.units', {
              quantity: formatQuantity(op.quantity_micro),
            })
            : null,
          op.notes,
        ].filter(Boolean).join(' · '),
      }),
    );
    const right = el('div');
    right.style.textAlign = 'right';
    right.append(Object.assign(el('div', 'row-amount'), {
      textContent: formatMoney(op.amount_cents),
    }));
    if (op.linked_transaction_id) {
      right.append(badge(t('investments.linked'), 'linked'));
    }
    if (op._pending) right.append(badge(t('movements.pending'), 'pending'));
    row.append(main, right);
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    const open = () => {
      parentSheet.close();
      openOperationSheet(op, {}, redraw);
    };
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
    host.append(row);
  }
  return host;
}

// Closing an asset keeps its history and takes it out of the active portfolio.
// With something still in it, that means saying what came out of it first.
// Deleting is offered only while it has nothing to lose.
//
// Every sheet on this screen redraws the page when it closes, so nothing in one
// does it a second time.
function buildAssetStateActions(position, redraw, sheet) {
  const { asset } = position;
  const host = el('div');
  host.style.marginTop = '16px';

  const closeBtn = el('button', 'btn btn-secondary btn-block',
    t(asset.closed ? 'investments.reopenAsset' : 'investments.closeAsset'));
  closeBtn.type = 'button';
  guardedSave(closeBtn, async () => {
    if (!asset.closed && position.held) {
      sheet.close();
      openClosingSheet(position, redraw);
      return;
    }
    if (asset.closed) await reopenAsset(asset);
    else await saveAsset({ ...asset, closed: 1 });
    toast(t(asset.closed ? 'investments.reopened' : 'investments.closed'));
    sheet.close();
  });
  host.append(closeBtn, Object.assign(el('p', 'muted small'), {
    textContent: t('investments.closeAsset.hint'),
  }));

  const del = el('button', 'btn btn-danger btn-block',
    t('investments.deleteAsset'));
  del.type = 'button';
  del.style.marginTop = '12px';
  if (position.operations.length) {
    del.disabled = true;
    host.append(del, Object.assign(el('p', 'muted small'), {
      textContent: t('investments.deleteAsset.blocked',
        { count: position.operations.length }),
    }));
  } else {
    guardedSave(del, async () => {
      await saveAsset({ ...asset, deleted: 1 });
      toast(t('investments.assetDeleted'));
      sheet.close();
    });
    host.append(del);
  }
  return host;
}

async function saveAsset(row) {
  await putLocal('assets', {
    ...row, updated_at: nowIso(), device_id: await deviceId(),
  });
  requestSync();
}

// The last thing that happens to an asset: everything in it comes out. The same
// form as any other withdrawal or sale, filled in with all that is left, so the
// commission and the movement in the current account are offered here as well.
async function openClosingSheet(position, redraw) {
  const { asset } = position;
  const content = el('div');
  const sheet = openSheet(t('investments.closing.title', { name: asset.name }),
    content, { onClose: redraw });
  content.append(
    el('p', 'muted small', t('investments.closing.body')),
    await buildInvestmentForm(null, async (_message, { date }) => {
      if (!position.tracked) await valueAtNothing(position, date);
      await saveAsset({ ...asset, closed: 1 });
      toast(t('investments.closed'));
      sheet.close();
    }, {
      assetId: asset.id,
      closing: {
        quantityMicro: position.tracked ? position.quantityMicro : 0,
        amountCents: position.valueCents,
      },
    }),
  );
}

// An account has no units to run out of: what says that it is empty is a
// valuation of zero. On the closing date, or on the date of the last price if
// that is later, because the latest price is the one that counts.
async function valueAtNothing({ asset, priceDate }, date) {
  const day = priceDate && priceDate > date ? priceDate : date;
  await saveValuation(asset.id, day, 0, 'manual');
}

// Undoes the zero that closing left behind, or an account reopened by mistake
// would stay at nothing until somebody typed its value again.
async function reopenAsset(asset) {
  const last = (await getLive('valuations'))
    .filter((v) => v.asset_id === asset.id)
    .reduce((a, v) => (!a || v.date > a.date ? v : a), null);
  if (!isTracked(asset) && last && last.unit_price_micro_cents === 0) {
    await putLocal('valuations', {
      ...last, deleted: 1, updated_at: nowIso(), device_id: await deviceId(),
    });
  }
  await saveAsset({ ...asset, closed: 0 });
}

async function openOperationSheet(existing, options, redraw) {
  const content = el('div');
  const sheet = openSheet(
    t(existing ? 'investments.editOperation' : 'investments.newOperation'),
    content, { onClose: redraw },
  );
  const form = await buildInvestmentForm(existing, () => {
    sheet.close();
    toast(t('investments.operationSaved'));
  }, options);
  content.append(form);
  if (existing) content.append(buildDeleteOperation(existing, sheet, redraw));
}

// Deleting is the one place the operation and its cash movement travel
// together: leaving the movement behind would put money in the balance with
// nothing to explain it. The undo restores both, so the pair is never half
// gone for longer than the toast.
function buildDeleteOperation(op, sheet, redraw) {
  const del = el('button', 'btn btn-danger btn-block', t('common.delete'));
  del.type = 'button';
  del.style.marginTop = '12px';

  const setDeleted = async (deleted) => {
    await putLocal('investment_transactions', {
      ...op, deleted, updated_at: nowIso(), device_id: await deviceId(),
    });
    if (op.linked_transaction_id) {
      const movement = await getById('transactions', op.linked_transaction_id);
      // Already gone, or never reached this device: nothing to do, and nothing
      // to complain about either.
      if (movement) {
        await putLocal('transactions', {
          ...movement, deleted, updated_at: nowIso(),
          device_id: await deviceId(),
        });
      }
    }
    requestSync();
  };

  guardedSave(del, async () => {
    await setDeleted(1);
    sheet.close();
    toast(t(op.linked_transaction_id
      ? 'investments.operationAndMovementDeleted'
      : 'investments.operationDeleted'), 'ok', {
      label: t('common.undo'),
      fn: async () => {
        await setDeleted(0);
        redraw();
      },
    });
  });
  return del;
}

// --- value over time ------------------------------------------------------

// The window starts at the first operation: a portfolio's history is as long as
// it has one, and padding it with empty months says nothing.
function buildSeries(assets, txs, valuations) {
  const dates = txs.map((tx) => tx.date).filter(Boolean);
  if (!dates.length) return null;
  const from = dates.reduce((min, d) => (d < min ? d : min), dates[0]);
  const today = todayIso();
  const keys = bucketKeysBetween(from, today, state.granularity);
  // A month grid over fifteen years is unreadable and slow; step up instead.
  const granularity = keys.length > 36 ? 'year'
    : keys.length > 18 ? 'quad' : state.granularity;
  const finalKeys = granularity === state.granularity
    ? keys : bucketKeysBetween(from, today, granularity);
  const multiYear = from.slice(0, 4) !== today.slice(0, 4);
  return valueSeries(assets, txs, valuations, finalKeys, granularity,
    { userId: state.userId }).map((bucket) => ({
    ...bucket,
    label: bucketLabel(bucket.key, granularity, multiYear),
  }));
}

function buildTrendCard(series) {
  const P = palette();
  const card = el('div', 'card');
  const labels = series.map((b) => b.label);
  // The bucket in progress is drawn dashed, the same signal the paired bars on
  // the statistics screen use for a month that has not finished.
  const incompleteLast = series[series.length - 1].incomplete;
  const seriesList = [
    {
      name: t('investments.series.value'),
      color: P.slots[0],
      values: series.map((b) => b.valueCents),
      incompleteLast,
    },
    {
      name: t('investments.series.contributed'),
      color: P.context,
      values: series.map((b) => b.netContributedCents),
      incompleteLast,
      context: true,   // the reference line, not the subject
    },
  ];
  const scroll = el('div', 'chart-scroll');
  scroll.append(multiLine(labels, seriesList, FMT));
  card.append(scroll, buildTrendLegend(seriesList),
    buildTrendTable(series, seriesList));
  return card;
}

function buildTrendLegend(seriesList) {
  const legend = el('div', 'legend');
  for (const s of seriesList) {
    const item = el('span', 'legend-item');
    const swatch = el('span', 'legend-swatch');
    swatch.style.background = s.color;
    item.append(swatch, document.createTextNode(s.name));
    legend.append(item);
  }
  return legend;
}

function buildTrendTable(series, seriesList) {
  const details = el('details');
  details.style.marginTop = '10px';
  const summary = el('summary', 'muted small', t('stats.showTable'));
  summary.style.cursor = 'pointer';
  const scroll = el('div', 'table-scroll');
  const table = el('table', 'stat-table');
  table.innerHTML =
    `<thead><tr><th>${escapeHtml(t('stats.col.month'))}</th>`
    + seriesList.map((s) => `<th class="num">${escapeHtml(s.name)}</th>`).join('')
    + `<th class="num">${escapeHtml(t('investments.gain'))}</th></tr></thead>`;
  const tbody = el('tbody');
  for (const bucket of series) {
    const tr = el('tr');
    tr.innerHTML = `<td>${escapeHtml(bucket.label)}</td>`
      + `<td class="num">${formatMoney(bucket.valueCents)}</td>`
      + `<td class="num">${formatMoney(bucket.netContributedCents)}</td>`
      + `<td class="num">${escapeHtml(
        signed(bucket.totalReturnCents))}</td>`;
    tbody.append(tr);
  }
  table.append(tbody);
  scroll.append(table);
  details.append(summary, scroll);
  return details;
}

// --- actions --------------------------------------------------------------

function buildActions(positions, redraw) {
  const host = el('div', 'form-actions');
  const addOp = el('button', 'btn btn-primary', t('investments.newOperation'));
  addOp.type = 'button';
  addOp.addEventListener('click', () => openOperationSheet(null, {}, redraw));
  const addAsset = el('button', 'btn btn-secondary', t('investments.newAsset'));
  addAsset.type = 'button';
  addAsset.addEventListener('click', () => openAssetSheet(null, redraw));
  host.append(addOp, addAsset);

  // Only where there is something to look up. Whether this server will actually
  // do it is not knowable without asking, so the button is offered and the
  // answer explains itself.
  const quotable = positions.filter((p) => p.held && p.asset.symbol.trim());
  if (quotable.length) host.append(buildFetchPrices(quotable, redraw));
  return host;
}

function buildFetchPrices(quotable, redraw) {
  const button = el('button', 'btn btn-ghost', t('investments.fetchPrices'));
  button.type = 'button';
  guardedSave(button, async () => {
    let quotes;
    try {
      quotes = await fetchQuotes(quotable.map((p) => p.asset.symbol.trim()));
    } catch (error) {
      toast(t(error.kind === DISABLED
        ? 'investments.fetchPrices.disabled'
        : 'investments.fetchPrices.unreachable'), 'err');
      return;
    }
    openFetchedPrices(quotable, quotes, redraw);
  });
  return button;
}

/**
 * What the provider answered, before any of it is written down.
 *
 * A price is only a number until somebody knows its currency. A share listed in
 * New York is quoted in dollars, and saved as it comes it would be read as so
 * many euro. So a price in another currency is shown and cannot be saved, and
 * one whose currency nobody stated has to be ticked by hand.
 */
function openFetchedPrices(quotable, quotes, redraw) {
  const content = el('div');
  const chosen = new Map();   // asset id -> price
  const save = el('button', 'btn btn-primary btn-block');
  save.type = 'button';
  const updateSave = () => {
    save.disabled = chosen.size === 0;
    save.textContent = t('investments.fetchPrices.save', { count: chosen.size });
  };

  for (const { asset } of quotable) {
    const symbol = asset.symbol.trim();
    const quote = quotes[symbol];
    const foreign = !!quote?.currency && quote.currency !== getCurrency();
    const usable = !!quote && !foreign;

    const row = el('label', 'check-row');
    const box = el('input');
    box.type = 'checkbox';
    box.disabled = !usable;
    box.checked = usable && !!quote.currency;
    const choose = () => {
      if (box.checked) chosen.set(asset.id, quote.microCents);
      else chosen.delete(asset.id);
      updateSave();
    };
    box.addEventListener('change', choose);
    if (box.checked) choose();

    const text = el('div', 'row-main');
    text.append(el('div', 'row-title', asset.name));
    const say = (key, params) => text.append(
      el('div', 'row-sub row-sub-full', t(`investments.fetchPrices.${key}`, params)));
    if (!quote) say('none', { symbol });
    else {
      // Without a currency it is a bare number: writing the budget's symbol next
      // to it would be saying the very thing nobody knows.
      const price = quote.currency
        ? formatUnitPrice(quote.microCents, quote.currency)
        : formatUnitPriceInput(quote.microCents);
      if (foreign) say('foreign', { price, currency: getCurrency() });
      else if (!quote.currency) say('noCurrency', { price });
      else say('found', { price, symbol });
    }
    row.append(box, text);
    content.append(row);
  }
  updateSave();
  save.style.marginTop = '14px';
  content.append(save);

  const sheet = openSheet(t('investments.fetchPrices.title'), content,
    { onClose: redraw });
  guardedSave(save, async () => {
    const count = chosen.size;
    for (const [assetId, microCents] of chosen) {
      await saveValuation(assetId, todayIso(), microCents, 'quotes');
    }
    toast(t('investments.fetchPrices.done', { count }));
    sheet.close();
  });
}
