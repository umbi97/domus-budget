// Statistics: shared person+period selector, balance overview with
// previous-period deltas, unpaid invoices, category donut + sorted
// expandable table, multi-series trend (chart + table).
//
// Money flow rules: invoices count as income on their payment date (unpaid
// ones appear in the dedicated widget instead); contracts count as income
// on their payment date; per-user figures use the equal-split shares.

import { getLive } from '../db.js';
import { getTaxonomy, getCategoryMeta, orphanSlot } from '../taxonomy.js';
import { el, field, segmented, openSheet } from '../components.js';
import { pairedBars, donut, multiLine, palette } from '../charts.js';
import {
  formatMoney, todayIso, addDays, escapeHtml, formatMonthShort, formatPercent,
} from '../util.js';
import { t, getLocale } from '../i18n.js';

const state = {
  preset: '30g',
  customFrom: null,
  customTo: null,
  userId: '', // '' = whole family
  catKind: 'expense',
  granularity: 'month',
  trendSeries: null, // initialised to top categories on first render
  showTotal: true,
};

// Fixed color slots per trend series (color follows the entity).
const slotBySeries = new Map();

// Preset ids are state, not text: they stay as they are in every language.
const PRESETS = ['7g', '30g', '90g', '12m', 'ytd', 'prev', 'custom'];
const PRESET_KEY = { '7g': '7d', '30g': '30d', '90g': '90d' };
const presetLabel = (id) => t(`stats.period.${PRESET_KEY[id] || id}`);

const axisFmt = new Intl.NumberFormat(getLocale(), {
  notation: 'compact', maximumFractionDigits: 1,
});
const FMT = {
  axis: (cents) => axisFmt.format(cents / 100),
  value: (cents) => formatMoney(cents),
};

export async function renderStats(container) {
  const [transactions, invoices, contracts, users, taxonomy, catMeta] =
    await Promise.all([
      getLive('transactions'), getLive('invoices'), getLive('contracts'),
      getLive('users'), getTaxonomy(), getCategoryMeta(),
    ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const redraw = () => {
    container.innerHTML = '';
    renderStats(container);
  };

  // ---- shared controls ---------------------------------------------------
  // The period is resolved first: the controls display its two ends, whatever
  // preset produced them.
  const period = resolvePeriod();
  container.append(buildControls(users, period, redraw));

  const previous = previousPeriod(period);
  const flows = buildFlows(transactions, invoices, contracts, state.userId);
  const inPeriod = flows.filter((f) => f.date >= period.from && f.date <= period.to);
  const inPrevious = flows.filter((f) => f.date >= previous.from && f.date <= previous.to);

  // ---- 1. riepilogo saldo --------------------------------------------------
  container.append(el('h2', 'section-title', t('stats.summary')));
  container.append(buildTiles(inPeriod, inPrevious));

  const monthly = bucketize(inPeriod, period, 'month');
  if (monthly.length > 1) {
    const card = el('div', 'card');
    card.append(el('h3', 'card-title', t('stats.byMonth')));
    const scroll = el('div', 'chart-scroll');
    scroll.append(pairedBars(monthly.map((b) => ({
      label: b.label,
      income: b.income,
      expense: b.expense,
      saldo: b.income - b.expense,
      incomplete: b.incomplete,
    })), FMT));
    card.append(scroll, buildBarsLegend(), buildMonthlyTable(monthly));
    container.append(card);
  }

  // ---- 2. fatture non pagate -----------------------------------------------
  const unpaid = invoices.filter((i) => !i.payment_date &&
    (!state.userId || i.user_id === state.userId));
  if (unpaid.length) {
    const card = el('div', 'card');
    card.append(el('h3', 'card-title', t('stats.unpaidInvoices')));
    const byUser = new Map();
    for (const inv of unpaid) {
      const cur = byUser.get(inv.user_id) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total += inv.amount_cents;
      byUser.set(inv.user_id, cur);
    }
    for (const [uid, { count, total }] of byUser) {
      const row = el('div', 'summary-strip');
      row.style.marginBottom = '6px';
      row.innerHTML =
        `<span>${escapeHtml(userName.get(uid) || '?')} · `
        + `${escapeHtml(t('stats.unpaidCount', { count }))}</span>`
        + `<strong>${formatMoney(total)}</strong>`;
      card.append(row);
    }
    container.append(card);
  }

  // ---- 3. analysis by category ----------------------------------------------
  container.append(el('h2', 'section-title', t('stats.byCategory')));
  container.append(buildCategoryCard(inPeriod, inPrevious, taxonomy, catMeta, redraw));

  // ---- 4. trend over time ---------------------------------------------------
  container.append(el('h2', 'section-title', t('stats.overTime')));
  container.append(buildTrendCard(flows, period, taxonomy, catMeta, redraw));
}

// --- controls ------------------------------------------------------------------

function buildControls(users, period, redraw) {
  const card = el('div', 'card');

  const userSel = el('select', 'input');
  for (const [value, label] of
    [['', t('stats.user.everyone')], ...users.map((u) => [u.id, u.name])]) {
    const opt = el('option', '', label);
    opt.value = value;
    userSel.append(opt);
  }
  userSel.value = state.userId;
  userSel.addEventListener('change', () => {
    state.userId = userSel.value;
    redraw();
  });

  const chips = el('div', 'chips');
  for (const value of PRESETS) {
    const chip = el('button', 'chip chip-small', presetLabel(value));
    chip.type = 'button';
    chip.classList.toggle('selected', state.preset === value);
    chip.addEventListener('click', () => {
      // The window on screen becomes the starting point of the custom one:
      // switching to "custom" keeps what the user is looking at.
      state.customFrom = period.from;
      state.customTo = period.to;
      state.preset = value;
      redraw();
    });
    chips.append(chip);
  }

  // Both ends of the period are always on screen, for any preset: they make
  // the interval readable, and a tap on either is the fastest way to adjust it.
  const dates = el('div', 'inline-fields');
  dates.style.marginTop = '10px';
  const mkDate = (labelText, value) => {
    const wrap = el('div');
    const caption = el('span', 'field-hint', labelText);
    caption.style.marginTop = '0';
    const input = el('input', 'input');
    input.type = 'date';
    input.value = value;
    input.setAttribute('aria-label', labelText);
    wrap.append(caption, input);
    dates.append(wrap);
    return input;
  };
  const from = mkDate(t('stats.period.from'), period.from);
  const to = mkDate(t('stats.period.to'), period.to);

  const error = el('span', 'field-error');
  error.classList.add('hidden-block');

  // Editing either end makes the period custom by definition.
  const onDateChange = () => {
    if (!from.value || !to.value) return;
    if (from.value > to.value) {
      error.textContent = t('stats.period.order');
      error.classList.remove('hidden-block');
      return;
    }
    state.customFrom = from.value;
    state.customTo = to.value;
    state.preset = 'custom';
    redraw();
  };
  from.addEventListener('change', onDateChange);
  to.addEventListener('change', onDateChange);

  const periodWrap = el('div');
  periodWrap.append(chips, dates, error);
  card.append(field(t('stats.user.label'), userSel),
    field(t('stats.period.label'), periodWrap));
  return card;
}

function resolvePeriod() {
  const today = todayIso();
  // Local-day arithmetic: `toISOString()` would roll back to the previous day
  // for every hour Italy runs ahead of UTC, stretching the window by a day.
  const shift = (days) => addDays(today, -days);
  const year = Number(today.slice(0, 4));
  switch (state.preset) {
    case '7g': return { from: shift(6), to: today };
    case '30g': return { from: shift(29), to: today };
    case '90g': return { from: shift(89), to: today };
    case '12m': return { from: shift(364), to: today };
    case 'ytd': return { from: `${year}-01-01`, to: today };
    case 'prev': return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case 'custom':
      return state.customFrom && state.customTo
        ? { from: state.customFrom, to: state.customTo }
        : { from: shift(29), to: today };
    default: return { from: shift(29), to: today };
  }
}

// The equivalent window immediately before (calendar presets → previous year).
function previousPeriod({ from, to }) {
  if (state.preset === 'ytd' || state.preset === 'prev') {
    const shiftYear = (iso) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    return { from: shiftYear(from), to: shiftYear(to) };
  }
  const dayMs = 86400000;
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const days = Math.round((end - start) / dayMs) + 1;
  const prevEnd = addDays(from, -1);
  return { from: addDays(prevEnd, -(days - 1)), to: prevEnd };
}

// --- flows ----------------------------------------------------------------------

function buildFlows(transactions, invoices, contracts, userId) {
  const flows = [];
  for (const t of transactions) {
    let cents = t.amount_cents;
    if (userId) {
      const share = (t.shares || []).find((s) => s.user_id === userId);
      if (!share) continue;
      cents = share.share_cents;
    }
    flows.push({
      date: t.date, cents, kind: t.direction,
      category: t.category, subcategory: t.subcategory,
    });
  }
  for (const inv of invoices) {
    if (!inv.payment_date) continue; // unpaid → dedicated widget only
    if (userId && inv.user_id !== userId) continue;
    flows.push({ date: inv.payment_date, cents: inv.amount_cents, kind: 'income' });
  }
  for (const c of contracts) {
    if (userId && c.user_id !== userId) continue;
    flows.push({ date: c.payment_date, cents: c.amount_cents, kind: 'income' });
  }
  return flows;
}

const sumBy = (flows, kind) =>
  flows.filter((f) => f.kind === kind).reduce((s, f) => s + f.cents, 0);

// --- riepilogo -------------------------------------------------------------------

function buildTiles(current, previous) {
  const income = sumBy(current, 'income');
  const expense = sumBy(current, 'expense');
  const prevIncome = sumBy(previous, 'income');
  const prevExpense = sumBy(previous, 'expense');

  const tiles = el('div', 'tiles');
  tiles.append(
    tile(t('stats.balance'), income - expense, null,
      delta(income - expense, prevIncome - prevExpense, true)),
    tile(t('stats.income'), income, 'income', delta(income, prevIncome, true)),
    tile(t('stats.expenses'), expense, 'expense',
      delta(expense, prevExpense, false)),
  );
  return tiles;
}

function tile(label, cents, kind, deltaEl) {
  const box = el('div', 'tile');
  box.append(el('div', 'tile-label', label));
  box.append(el('div', `tile-value ${kind || ''}`, formatMoney(cents)));
  if (deltaEl) box.append(deltaEl);
  return box;
}

// upIsGood: whether an increase is good (income/saldo) or bad (expense).
function delta(current, previous, upIsGood) {
  const d = el('div', 'tile-delta');
  if (!previous) {
    d.textContent = t('stats.vsPreviousNone');
    d.classList.add('flat');
    return d;
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const arrow = pct > 0.5 ? '▲' : pct < -0.5 ? '▼' : '＝';
  const good = pct > 0.5 ? upIsGood : pct < -0.5 ? !upIsGood : null;
  d.textContent = t('stats.vsPrevious', {
    arrow, percent: formatPercent(Math.abs(pct) / 100),
  });
  d.classList.add(good === null ? 'flat' : good ? 'up' : 'down');
  return d;
}

function buildBarsLegend() {
  const P = palette();
  const legend = el('div', 'legend');
  for (const [color, label] of
    [[P.income, t('stats.income')], [P.expense, t('stats.expenses')],
      [P.line, t('stats.balance')]]) {
    const item = el('span', 'legend-item');
    const swatch = el('span', 'legend-swatch');
    swatch.style.background = color;
    item.append(swatch, document.createTextNode(label));
    legend.append(item);
  }
  return legend;
}

function buildMonthlyTable(buckets) {
  const details = el('details');
  details.style.marginTop = '10px';
  const summary = el('summary', 'muted small', t('stats.showTable'));
  summary.style.cursor = 'pointer';
  const scroll = el('div', 'table-scroll');
  const table = el('table', 'stat-table');
  table.innerHTML =
    `<thead><tr><th>${escapeHtml(t('stats.col.month'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.income'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.expenses'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.balance'))}</th></tr></thead>`;
  const tbody = el('tbody');
  for (const b of buckets) {
    const tr = el('tr');
    tr.innerHTML =
      `<td>${escapeHtml(b.label)}</td><td class="num">${formatMoney(b.income)}</td>` +
      `<td class="num">${formatMoney(b.expense)}</td>` +
      `<td class="num">${formatMoney(b.income - b.expense)}</td>`;
    tbody.append(tr);
  }
  table.append(tbody);
  scroll.append(table);
  details.append(summary, scroll);
  return details;
}

// --- bucketing --------------------------------------------------------------------

function bucketKey(date, granularity) {
  if (granularity === 'year') return date.slice(0, 4);
  if (granularity === 'quad') {
    const month = Number(date.slice(5, 7));
    return `${date.slice(0, 4)}-Q${Math.ceil(month / 4)}`;
  }
  return date.slice(0, 7);
}

function bucketLabel(key, granularity, multiYear) {
  if (granularity === 'year') return key;
  if (granularity === 'quad') {
    const [year, q] = key.split('-Q');
    return `${t(`stats.quad.${q}`)} ${year.slice(2)}`;
  }
  const label = formatMonthShort(Number(key.slice(5, 7)));
  return multiYear ? `${label} ${key.slice(2, 4)}` : label;
}

function bucketKeysBetween(from, to, granularity) {
  const keys = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00`);
  const seen = new Set();
  while (cursor <= end) {
    const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-01`;
    const key = bucketKey(iso, granularity);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return keys;
}

function bucketize(flows, period, granularity) {
  const keys = bucketKeysBetween(period.from, period.to, granularity);
  const multiYear = period.from.slice(0, 4) !== period.to.slice(0, 4);
  const todayKey = bucketKey(todayIso(), granularity);
  const map = new Map(keys.map((k) => [k, { income: 0, expense: 0 }]));
  for (const f of flows) {
    const bucket = map.get(bucketKey(f.date, granularity));
    if (bucket) bucket[f.kind] += f.cents;
  }
  return keys.map((key) => ({
    key,
    label: bucketLabel(key, granularity, multiYear),
    income: map.get(key).income,
    expense: map.get(key).expense,
    incomplete: key === todayKey,
  }));
}

// --- analysis by category ---------------------------------------------------

function buildCategoryCard(current, previous, taxonomy, catMeta, redraw) {
  const card = el('div', 'card');
  card.append(segmented(
    [{ value: 'expense', label: t('stats.expenses') },
      { value: 'income', label: t('stats.income') }],
    state.catKind,
    (v) => { state.catKind = v; redraw(); },
    'segmented-inout',
  ));

  const P = palette();
  const totals = new Map();
  const subTotals = new Map();
  const prevTotals = new Map();
  for (const f of current) {
    if (f.kind !== state.catKind || !f.category) continue;
    totals.set(f.category, (totals.get(f.category) || 0) + f.cents);
    const subKey = `${f.category}||${f.subcategory}`;
    subTotals.set(subKey, (subTotals.get(subKey) || 0) + f.cents);
  }
  for (const f of previous) {
    if (f.kind !== state.catKind || !f.category) continue;
    prevTotals.set(f.category, (prevTotals.get(f.category) || 0) + f.cents);
  }

  const total = [...totals.values()].reduce((a, b) => a + b, 0);
  if (!total) {
    const empty = el('div', 'empty-state');
    empty.innerHTML = '<div class="empty-icon" aria-hidden="true">📊</div>'
      + escapeHtml(t('stats.noData'));
    card.append(empty);
    return card;
  }

  // Union of taxonomy and observed names: movements whose category was
  // renamed or deleted still count (they'd silently vanish otherwise).
  const categories = [...new Set([...Object.keys(taxonomy), ...totals.keys()])];
  const sorted = categories
    .map((c) => ({
      name: c,
      value: totals.get(c) || 0,
      // fixed slot per category (sort_order-based) — color follows the entity
      color: P.slots[(catMeta.get(c)?.slot ?? orphanSlot(c)) % P.slots.length],
      fmtValue: formatMoney(totals.get(c) || 0),
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);

  const layout = el('div', 'donut-layout');
  const donutHost = el('div', 'donut-host');
  donutHost.append(donut(
    sorted,
    t(state.catKind === 'expense' ? 'stats.expenses' : 'stats.income'),
    formatMoney(total),
    (item) => toggleRow(item.name),
  ));
  layout.append(donutHost);

  const scroll = el('div', 'table-scroll');
  const table = el('table', 'stat-table');
  table.innerHTML =
    `<thead><tr><th>${escapeHtml(t('stats.col.category'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.col.amount'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.col.share'))}</th>`
    + `<th class="num">${escapeHtml(t('stats.col.delta'))}</th></tr></thead>`;
  const tbody = el('tbody');

  const rowByName = new Map();
  for (const item of sorted) {
    const tr = el('tr', 'expandable');
    const pct = formatPercent(item.value / total);
    const prev = prevTotals.get(item.name) || 0;
    const deltaText = prev
      ? `${item.value >= prev ? '+' : '−'}`
        + formatPercent(Math.abs((item.value - prev) / prev))
      : t('common.emptyValue');
    tr.innerHTML =
      `<td><button type="button" class="row-toggle" aria-expanded="false">` +
      `<span class="legend-swatch" aria-hidden="true"></span>` +
      `${escapeHtml(catMeta.get(item.name)?.icon || '')} ${escapeHtml(item.name)}</button></td>` +
      `<td class="num">${item.fmtValue}</td><td class="num">${pct}</td>` +
      `<td class="num muted">${deltaText}</td>`;
    tbody.append(tr);
    // Set here rather than as a style= attribute in the markup above, so the
    // page's CSP can refuse inline styles outright.
    tr.querySelector('.legend-swatch').style.background = item.color;
    const btn = tr.querySelector('.row-toggle');
    rowByName.set(item.name, { tr, btn, expanded: false, subRows: [] });
    btn.addEventListener('click', () => toggleRow(item.name));
    // whole-row tap still works, without double-firing on the button itself
    tr.addEventListener('click', (e) => {
      if (!e.target.closest('.row-toggle')) toggleRow(item.name);
    });
  }
  table.append(tbody);
  scroll.append(table);
  layout.append(scroll);
  card.append(layout);

  function toggleRow(name) {
    const entry = rowByName.get(name);
    if (!entry) return;
    if (entry.expanded) {
      entry.subRows.forEach((r) => r.remove());
      entry.subRows = [];
      entry.expanded = false;
      entry.btn.setAttribute('aria-expanded', 'false');
      return;
    }
    // taxonomy subs ∪ observed subs, so renamed/deleted ones keep showing
    const subNames = new Set(taxonomy[name] || []);
    for (const key of subTotals.keys()) {
      const [cat, subName] = key.split('||');
      if (cat === name) subNames.add(subName);
    }
    const subs = [...subNames]
      .map((s) => ({ name: s, value: subTotals.get(`${name}||${s}`) || 0 }))
      .filter((s) => s.value > 0)
      .sort((a, b) => b.value - a.value);
    for (const sub of subs.reverse()) {
      const tr = el('tr', 'subrow');
      const pct = formatPercent(sub.value / total);
      tr.innerHTML =
        `<td>${escapeHtml(sub.name)}</td>` +
        `<td class="num">${formatMoney(sub.value)}</td>` +
        `<td class="num">${pct}</td><td></td>`;
      entry.tr.after(tr);
      entry.subRows.push(tr);
    }
    entry.expanded = true;
    entry.btn.setAttribute('aria-expanded', 'true');
  }

  return card;
}

// --- andamento nel tempo --------------------------------------------------------------

function buildTrendCard(flows, period, taxonomy, catMeta, redraw) {
  const card = el('div', 'card');
  const expenses = flows.filter((f) =>
    f.kind === 'expense' && f.date >= period.from && f.date <= period.to);

  // default: top 3 categories by spend
  if (state.trendSeries === null) {
    const totals = new Map();
    for (const f of expenses) {
      totals.set(f.category, (totals.get(f.category) || 0) + f.cents);
    }
    state.trendSeries = [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c]) => c);
  }
  for (const key of state.trendSeries) {
    if (!slotBySeries.has(key)) assignSlot(key);
  }

  const header = el('div', 'toolbar');
  header.append(segmented(
    [
      { value: 'month', label: t('stats.granularity.month') },
      { value: 'quad', label: t('stats.granularity.quarter') },
      { value: 'year', label: t('stats.granularity.year') },
    ],
    state.granularity,
    (v) => { state.granularity = v; redraw(); },
  ));
  card.append(header);

  const chipRow = el('div', 'chips');
  chipRow.style.marginBottom = '12px';
  const P = palette();
  for (const key of state.trendSeries) {
    const name = key.replace('||', ' · ');
    const chip = el('button', 'chip chip-small selected chip-removable', name);
    chip.type = 'button';
    chip.setAttribute('aria-label', t('stats.removeSeries', { name }));
    chip.style.borderColor = seriesColor(key, P);
    chip.addEventListener('click', () => {
      state.trendSeries = state.trendSeries.filter((k) => k !== key);
      redraw();
    });
    chipRow.append(chip);
  }
  const totalChip = el('button', 'chip chip-small', t('stats.totalExpenses'));
  totalChip.type = 'button';
  totalChip.classList.toggle('selected', state.showTotal);
  totalChip.setAttribute('aria-pressed', String(state.showTotal));
  totalChip.addEventListener('click', () => {
    state.showTotal = !state.showTotal;
    redraw();
  });
  chipRow.append(totalChip);
  const addChip = el('button', 'chip chip-small', t('stats.addSeries'));
  addChip.type = 'button';
  addChip.addEventListener('click', () => openSeriesSheet(taxonomy, catMeta, redraw));
  chipRow.append(addChip);
  card.append(chipRow);

  const keys = bucketKeysBetween(period.from, period.to, state.granularity);
  const multiYear = period.from.slice(0, 4) !== period.to.slice(0, 4);
  const labels = keys.map((k) => bucketLabel(k, state.granularity, multiYear));
  const todayKey = bucketKey(todayIso(), state.granularity);
  const incompleteLast = keys[keys.length - 1] === todayKey;

  const seriesValues = (filter) => {
    const map = new Map(keys.map((k) => [k, 0]));
    for (const f of expenses) {
      if (!filter(f)) continue;
      const key = bucketKey(f.date, state.granularity);
      if (map.has(key)) map.set(key, map.get(key) + f.cents);
    }
    return keys.map((k) => map.get(k));
  };

  const seriesList = state.trendSeries.map((key) => {
    const [category, subcategory] = key.split('||');
    return {
      name: key.replace('||', ' · '),
      color: seriesColor(key, P),
      values: seriesValues((f) => f.category === category &&
        (!subcategory || f.subcategory === subcategory)),
      incompleteLast,
    };
  });
  if (state.showTotal) {
    seriesList.push({
      name: t('stats.totalExpenses'),
      color: P.context,
      values: seriesValues(() => true),
      context: true,
      incompleteLast,
    });
  }

  if (!seriesList.length || keys.length < 2) {
    const empty = el('div', 'empty-state');
    empty.innerHTML = '<div class="empty-icon" aria-hidden="true">📈</div>'
      + escapeHtml(t('stats.pickSeries'));
    card.append(empty);
    return card;
  }

  const scroll = el('div', 'chart-scroll');
  scroll.append(multiLine(labels, seriesList, FMT));
  card.append(scroll);

  const legend = el('div', 'legend');
  for (const s of seriesList) {
    const item = el('span', 'legend-item');
    const swatch = el('span', 'legend-swatch');
    swatch.style.background = s.color;
    item.append(swatch, document.createTextNode(s.name));
    legend.append(item);
  }
  card.append(legend);

  // table twin: series × buckets
  const tScroll = el('div', 'table-scroll');
  tScroll.style.marginTop = '12px';
  const table = el('table', 'stat-table');
  const head = el('tr');
  head.innerHTML = `<th>${escapeHtml(t('stats.col.series'))}</th>`
    + labels.map((l) => `<th class="num">${escapeHtml(l)}</th>`).join('');
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const s of seriesList) {
    const tr = el('tr');
    tr.innerHTML = `<td>${escapeHtml(s.name)}</td>` +
      s.values.map((v) => `<td class="num">${formatMoney(v)}</td>`).join('');
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tScroll.append(table);
  card.append(tScroll);
  return card;
}

function assignSlot(key) {
  const used = new Set(slotBySeries.values());
  for (let i = 0; i < 8; i += 1) {
    if (!used.has(i)) {
      slotBySeries.set(key, i);
      return;
    }
  }
  slotBySeries.set(key, slotBySeries.size % 8);
}

function seriesColor(key, P) {
  if (!slotBySeries.has(key)) assignSlot(key);
  return P.slots[slotBySeries.get(key)];
}

function openSeriesSheet(taxonomy, catMeta, redraw) {
  const content = el('div');
  const MAX = 6;
  content.append(Object.assign(el('p', 'muted small'), {
    textContent: `Seleziona fino a ${MAX} serie (categorie o sottocategorie).`,
  }));
  const selected = new Set(state.trendSeries);
  const boxes = [];
  const refresh = () => {
    const full = selected.size >= MAX;
    for (const { box, key } of boxes) {
      box.disabled = full && !selected.has(key);
    }
  };
  const addCheckbox = (host, key, label, bold = false) => {
    const row = el('label', bold ? 'check-row check-row-head' : 'check-row');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = selected.has(key);
    box.addEventListener('change', () => {
      box.checked ? selected.add(key) : selected.delete(key);
      refresh();
    });
    row.append(box, document.createTextNode(label));
    host.append(row);
    boxes.push({ box, key });
  };
  for (const [category, subs] of Object.entries(taxonomy)) {
    addCheckbox(content, category,
      `${catMeta.get(category)?.icon || ''} ${category}`, true);
    const subHost = el('div', 'check-subs');
    for (const sub of subs) {
      addCheckbox(subHost, `${category}||${sub}`, sub);
    }
    content.append(subHost);
  }
  refresh();

  const apply = el('button', 'btn btn-primary', t('stats.apply'));
  apply.type = 'button';
  apply.style.marginTop = '14px';
  content.append(apply);
  const sheet = openSheet(t('stats.seriesSheet'), content);
  apply.addEventListener('click', () => {
    state.trendSeries = [...selected];
    sheet.close();
    redraw();
  });
}
