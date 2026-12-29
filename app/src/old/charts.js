// Hand-rolled SVG chart primitives (no external libraries).
// Specs follow the dataviz method: thin marks, 4px rounded data-ends,
// 2px lines, 2px surface gaps/rings, hairline solid grid, tooltips,
// validated categorical palette with fixed slot order.
//
// `grid`, `axis`, `muted`, `surface` and `context` below mirror tokens in
// css/style.css by hand — SVG presentation attributes cannot read CSS custom
// properties. Retheming the stylesheet without editing these leaves the charts
// drawing on a surface that is no longer there.

import { t } from '../core/i18n.js';
import { escapeHtml, formatPercent } from '../core/util.js';

const LIGHT = {
  slots: ['#2a78d6', '#14a06f', '#eda100', '#008300',
          '#4a3aa7', '#e34948', '#e87ba4', '#eb6834'],
  income: '#14a06f', // 3.34:1 on white (non-text marks need >=3:1)
  expense: '#e34948',
  line: '#2a78d6',
  grid: '#e2e8f0',
  axis: '#c6d0db',
  muted: '#5b6879', // matches --text-dim; 5.67:1 on white for 11px tick text
  ink: '#0b0b0b',
  surface: '#ffffff',
  context: '#5b6879',
};

const DARK = {
  slots: ['#3987e5', '#199e70', '#c98500', '#008300',
          '#9085e9', '#e66767', '#d55181', '#d95926'],
  income: '#199e70',
  expense: '#e66767',
  line: '#3987e5',
  grid: '#26344f',
  axis: '#3a4a68',
  muted: '#93a5bd', // matches dark --text-dim; 6.26:1 on surface
  ink: '#ffffff',
  surface: '#16233a',
  context: '#93a5bd',
};

export function palette() {
  return matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  return node;
}

// --- tooltip (shared singleton) ------------------------------------------------

let tipEl = null;

function tip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'chart-tip';
    document.body.append(tipEl);
  }
  return tipEl;
}

// `html` is written as markup, so every interpolated value must already be
// escaped by the caller. Category names and icons reach these tooltips, and
// both are free text that syncs from one device to all the others.
export function showTip(event, html) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = 'block';
  const pad = 12;
  const rect = t.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY - rect.height - pad;
  if (x + rect.width > innerWidth - 8) x = event.clientX - rect.width - pad;
  if (y < 8) y = event.clientY + pad;
  t.style.left = `${x}px`;
  t.style.top = `${y}px`;
}

export function hideTip() {
  if (tipEl) tipEl.style.display = 'none';
}

function hoverable(node, htmlFn) {
  node.addEventListener('pointerenter', (e) => showTip(e, htmlFn()));
  node.addEventListener('pointermove', (e) => showTip(e, htmlFn()));
  node.addEventListener('pointerleave', hideTip);
}

// --- scales ---------------------------------------------------------------------

/**
 * The lines of a value axis: round numbers, zero always among them, reaching
 * past the highest value and — when something is negative — past the lowest.
 *
 * At most five steps. A month spent beyond its income is the one a household
 * needs to see, so the space under zero is made whenever there is something to
 * put in it, and only then.
 */
export function axisTicks(values) {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  if (max === min) return [0, 1];   // nothing but zeros: any scale will do
  const power = 10 ** Math.floor(Math.log10((max - min) / 5));
  for (const m of [1, 2, 2.5, 5, 10, 20]) {
    const step = m * power;
    const above = Math.ceil(max / step);
    const below = Math.ceil(-min / step);
    if (above + below <= 5) {
      return Array.from({ length: above + below + 1 },
        (_, i) => (i - below) * step);
    }
  }
  return [min, 0, max];   // not reached: 20 steps always cover five
}

// Draws the grid with its labels, and returns the scale it was drawn to.
function valueAxis(svg, values, { W, m, plotH }, P, fmt) {
  const ticks = axisTicks(values);
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const y = (v) => m.top + ((high - v) / (high - low)) * plotH;
  for (const value of ticks) {
    const gy = y(value);
    svg.append(svgEl('line', {
      x1: m.left, x2: W - m.right, y1: gy, y2: gy,
      stroke: value === 0 ? P.axis : P.grid, 'stroke-width': 1,
    }));
    const label = svgEl('text', {
      x: m.left - 8, y: gy + 4, 'text-anchor': 'end',
      'font-size': 11, fill: P.muted,
    });
    label.textContent = fmt.axis(value);
    svg.append(label);
  }
  return y;
}

// --- paired bars + net line (Riepilogo saldo) -------------------------------------

// buckets: [{label, income, expense, saldo, incomplete}]  (values in cents)
export function pairedBars(buckets, fmt) {
  const P = palette();
  const W = 720;
  const H = 250;
  const m = { top: 14, right: 12, bottom: 26, left: 52 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });
  const y = valueAxis(svg,
    buckets.flatMap((b) => [b.income, b.expense, b.saldo]),
    { W, m, plotH }, P, fmt);

  const band = plotW / buckets.length;
  const barW = Math.min(24, Math.max(6, band * 0.28));
  const gap = 2; // surface gap between the paired bars

  buckets.forEach((b, i) => {
    const cx = m.left + band * (i + 0.5);
    const pairs = [
      ['income', b.income, P.income, cx - barW - gap / 2],
      ['expense', b.expense, P.expense, cx + gap / 2],
    ];
    for (const [kind, value, color, bx] of pairs) {
      const end = y(value);
      const height = Math.abs(y(0) - end);
      if (height > 0) {
        // rounded data-end, square baseline. An amount can be negative (a
        // refund entered as a negative expense), and then the bar hangs down.
        const r = Math.min(4, height) * (value < 0 ? -1 : 1);
        const rx = Math.abs(r);
        const path = svgEl('path', {
          d: `M ${bx} ${y(0)} V ${end + r} Q ${bx} ${end} ${bx + rx} ${end}` +
             ` H ${bx + barW - rx} Q ${bx + barW} ${end} ${bx + barW} ${end + r}` +
             ` V ${y(0)} Z`,
          fill: color,
          opacity: b.incomplete ? 0.55 : 1,
        });
        hoverable(path, () =>
          `<strong>${escapeHtml(b.label)}</strong><br>` +
          `${escapeHtml(t(kind === 'income' ? 'stats.income' : 'stats.expenses'))}: `
          + `${fmt.value(value)}`);
        svg.append(path);
      }
    }
    const xLabel = svgEl('text', {
      x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: P.muted,
    });
    xLabel.textContent = b.label;
    svg.append(xLabel);
  });

  // The balance, below zero in a month that spent more than came in.
  const points = buckets.map((b, i) => ({
    x: m.left + (plotW / buckets.length) * (i + 0.5),
    y: y(b.saldo),
    b,
  }));
  for (let i = 1; i < points.length; i += 1) {
    svg.append(svgEl('line', {
      x1: points[i - 1].x, y1: points[i - 1].y,
      x2: points[i].x, y2: points[i].y,
      stroke: P.line, 'stroke-width': 2, 'stroke-linecap': 'round',
      'stroke-dasharray': points[i].b.incomplete ? '4 4' : 'none',
    }));
  }
  for (const p of points) {
    const ring = svgEl('circle', {
      cx: p.x, cy: p.y, r: 6, fill: P.surface,
    });
    const dot = svgEl('circle', { cx: p.x, cy: p.y, r: 4, fill: P.line });
    hoverable(dot, () =>
      `<strong>${escapeHtml(p.b.label)}</strong><br>`
      + `${escapeHtml(t('stats.balance'))}: ${fmt.value(p.b.saldo)}`);
    svg.append(ring, dot);
  }
  return svg;
}

// --- donut ------------------------------------------------------------------------

// items: [{name, value, color}]; centerLabel/centerValue for the hole.
export function donut(items, centerLabel, centerValue, onSlice) {
  const P = palette();
  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = 108;
  const rInner = 72;
  const total = items.reduce((s, d) => s + d.value, 0) || 1;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`, class: 'chart-svg chart-donut',
  });

  let angle = -Math.PI / 2;
  for (const item of items) {
    // a full-circle arc has identical endpoints and renders nothing,
    // so cap a 100% slice just short of 2π
    const sweep = Math.min((item.value / total) * Math.PI * 2,
      Math.PI * 2 - 0.001);
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;
    const large = sweep > Math.PI ? 1 : 0;
    const p0 = [cx + rOuter * Math.cos(a0), cy + rOuter * Math.sin(a0)];
    const p1 = [cx + rOuter * Math.cos(a1), cy + rOuter * Math.sin(a1)];
    const p2 = [cx + rInner * Math.cos(a1), cy + rInner * Math.sin(a1)];
    const p3 = [cx + rInner * Math.cos(a0), cy + rInner * Math.sin(a0)];
    const path = svgEl('path', {
      d: `M ${p0} A ${rOuter} ${rOuter} 0 ${large} 1 ${p1}` +
         ` L ${p2} A ${rInner} ${rInner} 0 ${large} 0 ${p3} Z`,
      fill: item.color,
      stroke: P.surface,
      'stroke-width': 2, // surface gap between segments
      cursor: onSlice ? 'pointer' : 'default',
    });
    const pct = formatPercent(item.value / total);
    hoverable(path, () =>
      `<strong>${escapeHtml(item.name)}</strong><br>${item.fmtValue} · ${pct}`);
    if (onSlice) {
      path.setAttribute('role', 'button');
      path.setAttribute('tabindex', '0');
      path.setAttribute('aria-label', `${item.name}: ${item.fmtValue} · ${pct}`);
      path.addEventListener('click', () => onSlice(item));
      path.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSlice(item);
        }
      });
    }
    svg.append(path);
  }

  const label = svgEl('text', {
    x: cx, y: cy - 8, 'text-anchor': 'middle', 'font-size': 12, fill: P.muted,
  });
  label.textContent = centerLabel;
  const value = svgEl('text', {
    x: cx, y: cy + 14, 'text-anchor': 'middle',
    'font-size': 19, 'font-weight': 700, fill: P.ink,
  });
  value.textContent = centerValue;
  svg.append(label, value);
  return svg;
}

// --- multi-series line chart ---------------------------------------------------------

// labels: bucket labels; seriesList: [{name, color, values[], context, incompleteLast}]
export function multiLine(labels, seriesList, fmt) {
  const P = palette();
  const W = 720;
  const H = 260;
  const m = { top: 14, right: 14, bottom: 26, left: 52 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;
  const x = (i) => labels.length === 1
    ? m.left + plotW / 2
    : m.left + (plotW / (labels.length - 1)) * i;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });
  const y = valueAxis(svg, seriesList.flatMap((s) => s.values),
    { W, m, plotH }, P, fmt);

  // x labels (skip some when crowded)
  const step = Math.ceil(labels.length / 8);
  labels.forEach((label, i) => {
    if (i % step !== 0 && i !== labels.length - 1) return;
    const t = svgEl('text', {
      x: x(i), y: H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: P.muted,
    });
    t.textContent = label;
    svg.append(t);
  });

  for (const series of seriesList) {
    for (let i = 1; i < series.values.length; i += 1) {
      const dashed = series.incompleteLast && i === series.values.length - 1;
      svg.append(svgEl('line', {
        x1: x(i - 1), y1: y(series.values[i - 1]),
        x2: x(i), y2: y(series.values[i]),
        stroke: series.color, 'stroke-width': 2, 'stroke-linecap': 'round',
        'stroke-dasharray': dashed ? '4 4' : 'none',
        opacity: series.context ? 0.8 : 1,
      }));
    }
    series.values.forEach((value, i) => {
      const ring = svgEl('circle', {
        cx: x(i), cy: y(value), r: 6, fill: P.surface,
      });
      const dot = svgEl('circle', {
        cx: x(i), cy: y(value), r: 4, fill: series.color,
      });
      hoverable(dot, () =>
        `<strong>${escapeHtml(series.name)}</strong><br>${escapeHtml(labels[i])}: ${fmt.value(value)}`);
      svg.append(ring, dot);
    });
  }
  return svg;
}
