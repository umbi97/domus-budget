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

import { getLive, canEdit, putLocal, deviceId, getById } from '../db.js';
import { requestSync } from '../sync.js';
import { el, field, openSheet, guardedSave } from '../components.js';
import { fetchQuotes, DISABLED } from '../quotes.js';
import { donut, multiLine, palette } from '../charts.js';
import { bucketKeysBetween, bucketLabel } from '../buckets.js';
import {
  buildPositions, portfolioTotals, allocationByClass, valueSeries,
  assetClassSlot,
} from '../portfolio.js';
import { formatQuantity, formatUnitPrice } from '../units.js';
import {
  formatMoney, formatDate, formatPercent, escapeHtml, todayIso, toast, nowIso,
} from '../util.js';
import { t, getLocale } from '../i18n.js';
import {
  buildInvestmentForm, openAssetSheet, openValuationSheet, assetClassLabel,
  kindLabel, isTracked, priceNote, valuationId,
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

export async function renderInvestments(container) {
  const [assets, txs, valuations, users, editable] = await Promise.all([
    getLive('assets'), getLive('investment_transactions'),
    getLive('valuations'), getLive('users'), canEdit(),
  ]);
  const redraw = () => {
    container.innerHTML = '';
    renderInvestments(container);
  };

  if (!assets.length) {
    container.append(buildEmptyState(editable, redraw));
    return;
  }

  const positions = buildPositions(assets, txs, valuations,
    { userId: state.userId });
  // A closed asset with nothing left in it is history: out of the list unless
  // asked for. A closed one still holding something stays visible regardless —
  // hiding money because a flag was set would be the worse surprise.
  const shown = positions.filter(
    (p) => state.showClosed || !p.asset.closed || p.held,
  );
  const totals = portfolioTotals(shown);

  container.append(buildControls(users, positions, redraw));
  container.append(buildTiles(totals));
  const note = buildHonestyNote(totals);
  if (note) container.append(note);

  const allocation = allocationByClass(shown);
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
  const userSel = el('select', 'sort-select');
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
  const closed = positions.filter((p) => p.asset.closed
    && p.quantityMicro === 0);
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

// Return over what was actually put in. Not annualised: that is a different
// figure and claiming it here without the maths behind it would be a lie.
function returnRatio(totals) {
  const base = totals.costBasisCents || totals.netContributedCents;
  if (!base) return null;
  const ratio = totals.totalReturnCents / Math.abs(base);
  const node = el('div', 'tile-delta');
  node.textContent = formatPercent(ratio);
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

  if (position.priced && position.costBasisCents) {
    const gain = el('div', 'row-gain');
    gain.textContent = signed(position.unrealizedCents);
    gain.classList.add(position.unrealizedCents >= 0 ? 'income' : 'expense');
    right.append(gain);
  }
  if (!position.priced || position.stale) {
    right.append(badge(priceNote(position),
      position.priced ? 'stale' : 'unpriced'));
  }
  if (asset.closed && position.quantityMicro === 0) {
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
  addOp.addEventListener('click', async () => {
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
  rows.push([t('investments.totalReturn'),
    signed(position.totalReturnCents)]);

  const host = el('div');
  for (const [label, value] of rows) {
    const strip = el('div', 'summary-strip');
    strip.style.marginBottom = '6px';
    strip.innerHTML = `<span>${escapeHtml(label)}</span>`
      + `<strong>${escapeHtml(value)}</strong>`;
    host.append(strip);
  }
  host.append(Object.assign(el('p', 'muted small'), {
    textContent: priceNote(position),
  }));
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
// Deleting is offered only while it has nothing to lose.
function buildAssetStateActions(position, redraw, sheet) {
  const { asset } = position;
  const host = el('div');
  host.style.marginTop = '16px';

  const closeBtn = el('button', 'btn btn-secondary btn-block',
    t(asset.closed ? 'investments.reopenAsset' : 'investments.closeAsset'));
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', async () => {
    await saveAsset({ ...asset, closed: asset.closed ? 0 : 1 });
    toast(t(asset.closed ? 'investments.reopened' : 'investments.closed'));
    sheet.close();
    redraw();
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
    del.addEventListener('click', async () => {
      await saveAsset({ ...asset, deleted: 1 });
      toast(t('investments.assetDeleted'));
      sheet.close();
      redraw();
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

async function openOperationSheet(existing, options, redraw) {
  const content = el('div');
  const sheet = openSheet(
    t(existing ? 'investments.editOperation' : 'investments.newOperation'),
    content, { onClose: redraw },
  );
  const form = await buildInvestmentForm(existing, () => {
    sheet.close();
    toast(t('investments.operationSaved'));
    redraw();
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

  del.addEventListener('click', async () => {
    await setDeleted(1);
    sheet.close();
    redraw();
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
        signed(bucket.valueCents - bucket.netContributedCents))}</td>`;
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
    let prices;
    try {
      prices = await fetchQuotes(quotable.map((p) => p.asset.symbol.trim()));
    } catch (error) {
      toast(t(error.kind === DISABLED
        ? 'investments.fetchPrices.disabled'
        : 'investments.fetchPrices.unreachable'), 'err');
      return;
    }
    const today = todayIso();
    let written = 0;
    for (const position of quotable) {
      const micro = prices[position.asset.symbol.trim()];
      if (micro == null) continue;
      // Same deterministic id a hand-typed price gets, so fetching today after
      // typing today replaces that price instead of adding a second one.
      const id = valuationId(position.asset.id, today);
      const found = await getById('valuations', id);
      await putLocal('valuations', {
        id,
        created_at: found ? found.created_at : nowIso(),
        updated_at: nowIso(),
        deleted: 0,
        asset_id: position.asset.id,
        date: today,
        unit_price_micro_cents: micro,
        source: 'quotes',
        device_id: await deviceId(),
      });
      written += 1;
    }
    requestSync();
    const missed = quotable.length - written;
    toast(missed
      ? t('investments.fetchPrices.partial', { count: written, missed })
      : t('investments.fetchPrices.done', { count: written }));
    redraw();
  });
  return button;
}
