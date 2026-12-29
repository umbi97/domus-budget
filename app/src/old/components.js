// Reusable UI widgets: segmented control, chips, autocomplete,
// amount field with formula preview, date field, bottom sheet / drawer.

import { parseAmount, evaluateAmount } from '../core/formula.js';
import { formatMoney, todayIso, escapeHtml, toast } from '../core/util.js';
import { t, decimalSeparator } from '../core/i18n.js';

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// A `label` wrapper would send clicks on the label text to the first button
// inside composite controls (chips, segmented), silently changing the value.
// So: real <label for> when the control has a single input, div+group otherwise.
let fieldSeq = 0;

export function field(labelText, control, hint) {
  const id = ++fieldSeq;
  const wrap = el('div', 'field');
  const input = control.matches?.('input,select,textarea') ? control : control.input;

  let label;
  if (input) {
    label = el('label', 'field-label', labelText);
    if (!input.id) input.id = `field-input-${id}`;
    label.htmlFor = input.id;
  } else {
    label = el('span', 'field-label', labelText);
    label.id = `field-label-${id}`;
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-labelledby', label.id);
  }
  wrap.append(label, control);

  const describedBy = [];
  const applyDescribedBy = () => {
    const target = input || wrap;
    if (describedBy.length) target.setAttribute('aria-describedby', describedBy.join(' '));
    else target.removeAttribute('aria-describedby');
  };
  if (hint) {
    const hintEl = el('span', 'field-hint', hint);
    hintEl.id = `field-hint-${id}`;
    wrap.append(hintEl);
    describedBy.push(hintEl.id);
    applyDescribedBy();
  }

  let errEl = null;
  wrap.setError = (message) => {
    wrap.classList.add('invalid');
    if (!errEl) {
      errEl = el('span', 'field-error');
      errEl.id = `field-error-${id}`;
      wrap.append(errEl);
      describedBy.unshift(errEl.id);
    }
    errEl.textContent = message;
    (input || wrap).setAttribute('aria-invalid', 'true');
    applyDescribedBy();
  };
  wrap.clearError = () => {
    if (!errEl) return;
    wrap.classList.remove('invalid');
    errEl.remove();
    describedBy.splice(describedBy.indexOf(errEl.id), 1);
    errEl = null;
    (input || wrap).removeAttribute('aria-invalid');
    applyDescribedBy();
  };
  wrap.focusControl = () => {
    (input || wrap.querySelector('button, input, select'))?.focus();
    wrap.scrollIntoView({ block: 'center' });
  };
  return wrap;
}

// --- Segmented control -----------------------------------------------------

export function segmented(options, value, onChange, className = '') {
  const wrap = el('div', `segmented ${className}`);
  wrap.setAttribute('role', 'radiogroup');
  const buttons = [];

  const select = (btn, { focus = false, fire = true } = {}) => {
    for (const b of buttons) {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', String(active));
      b.tabIndex = active ? 0 : -1;
    }
    if (focus) btn.focus();
    if (fire) onChange(btn.dataset.value);
  };

  options.forEach((opt, i) => {
    const btn = el('button', 'segment', opt.label);
    btn.type = 'button';
    btn.dataset.value = opt.value;
    btn.setAttribute('role', 'radio');
    const active = opt.value === value;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.tabIndex = active ? 0 : -1;
    btn.addEventListener('click', () => select(btn));
    btn.addEventListener('keydown', (e) => {
      const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const next = buttons[(i + delta + buttons.length) % buttons.length];
      select(next, { focus: true });
    });
    buttons.push(btn);
    wrap.append(btn);
  });
  // no initial value: the first segment still needs a tab stop
  if (!buttons.some((b) => b.tabIndex === 0) && buttons[0]) buttons[0].tabIndex = 0;
  return wrap;
}

// --- Chip select (single or multi) ------------------------------------------

export function chipSelect({ options, multi = false, value, onChange }) {
  // Null is "nothing chosen". An empty string is a choice like any other: the
  // owner of an asset is '' when it belongs to the household.
  const selected = new Set(multi ? value : value != null ? [value] : []);
  const wrap = el('div', 'chips');
  const sync = () => {
    wrap.querySelectorAll('.chip').forEach((c) => {
      const on = selected.has(c.dataset.value);
      c.classList.toggle('selected', on);
      c.setAttribute('aria-pressed', String(on));
    });
  };
  for (const opt of options) {
    const chip = el('button', 'chip');
    chip.type = 'button';
    chip.dataset.value = opt.value;
    // Both halves are escaped: an icon is free text typed in Settings, not a
    // picked emoji, and it syncs to every device.
    chip.innerHTML = `${opt.icon ? `<span class="chip-icon">${escapeHtml(opt.icon)}</span>` : ''}${escapeHtml(opt.label)}`;
    chip.addEventListener('click', () => {
      if (multi) {
        selected.has(opt.value) ? selected.delete(opt.value) : selected.add(opt.value);
      } else {
        selected.clear();
        selected.add(opt.value);
      }
      sync();
      onChange(multi ? [...selected] : opt.value);
    });
    wrap.append(chip);
  }
  sync();
  // Programmatic update (e.g. a suggested category): repaints the chips but
  // never fires onChange — it isn't a choice the user made.
  wrap.setValue = (next) => {
    selected.clear();
    for (const v of multi ? next || [] : next != null ? [next] : []) {
      selected.add(v);
    }
    sync();
  };
  return wrap;
}

// --- Autocomplete input ------------------------------------------------------

let autocompleteSeq = 0;

// onPick (optional): called with the chosen text when the value comes from the
// suggestion list. Picking also dispatches 'input', so a plain listener cannot
// tell "chose from the list" from "is typing".
export function autocomplete({
  placeholder = '', getSuggestions, value = '', onPick = null,
}) {
  const seq = ++autocompleteSeq;
  const wrap = el('div', 'autocomplete');
  const input = el('input', 'input');
  input.type = 'text';
  input.placeholder = placeholder;
  input.value = value;
  input.autocomplete = 'off';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-autocomplete', 'list');
  const list = el('div', 'suggestions hidden');
  list.id = `suggestions-${seq}`;
  list.setAttribute('role', 'listbox');
  input.setAttribute('aria-controls', list.id);
  wrap.append(input, list);

  let items = [];
  let highlighted = -1;
  let suppressRefresh = false; // a pick dispatches 'input'; don't reopen on it

  const setHighlighted = (index) => {
    highlighted = index;
    list.querySelectorAll('.suggestion').forEach((s, i) => {
      s.classList.toggle('highlighted', i === index);
      s.setAttribute('aria-selected', String(i === index));
    });
    if (index >= 0) {
      input.setAttribute('aria-activedescendant', `suggestion-${seq}-${index}`);
      list.children[index]?.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const close = () => {
    list.classList.add('hidden');
    input.setAttribute('aria-expanded', 'false');
    setHighlighted(-1);
  };

  const pick = (text) => {
    suppressRefresh = true;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
    onPick?.(text);
  };

  async function refresh() {
    if (suppressRefresh) {
      suppressRefresh = false;
      return close();
    }
    items = await getSuggestions(input.value);
    list.innerHTML = '';
    if (!items.length) return close();
    items.forEach((text, i) => {
      const item = el('div', 'suggestion', text);
      item.id = `suggestion-${seq}-${i}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // keep input focus
        pick(text);
      });
      list.append(item);
    });
    list.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    setHighlighted(-1);
  }

  input.addEventListener('focus', refresh);
  input.addEventListener('input', refresh);
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (list.classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted(e.key === 'ArrowDown'
        ? Math.min(highlighted + 1, items.length - 1)
        : Math.max(highlighted - 1, 0));
    } else if (e.key === 'Enter' && highlighted >= 0) {
      e.preventDefault();
      pick(items[highlighted]);
    } else if (e.key === 'Escape') {
      close();
    }
  });

  wrap.input = input;
  return wrap;
}

// --- Amount field with formula support ---------------------------------------

export function amountField(initial = '') {
  const wrap = el('div', 'amount-field');
  const input = el('input', 'input input-amount');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.placeholder = t('common.amountPlaceholder', { sep: decimalSeparator });
  input.value = initial;
  const preview = el('div', 'amount-preview');
  const ops = el('div', 'amount-ops');
  for (const op of ['+', '−', '×', '÷']) {
    const btn = el('button', 'op-btn', op);
    btn.type = 'button';
    btn.tabIndex = -1;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const map = { '−': '-', '×': '*', '÷': '/' };
      input.value += map[op] || op;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    ops.append(btn);
  }
  const update = () => {
    const cents = parseAmount(input.value);
    const isFormula = /[+\-*/×÷()]/.test(input.value.replace(/^-/, ''));
    if (cents === null) {
      const reason = evaluateAmount(input.value) === null
        ? 'common.invalidFormula' : 'common.amountTooLarge';
      preview.textContent = input.value.trim() ? t(reason) : '';
      preview.className = 'amount-preview invalid';
    } else {
      preview.textContent = isFormula ? `= ${formatMoney(cents)}` : '';
      preview.className = 'amount-preview';
    }
  };
  input.addEventListener('input', update);
  update();
  wrap.append(input, ops, preview);
  wrap.input = input;
  wrap.getCents = () => parseAmount(input.value);
  return wrap;
}

// --- Date field with quick chips ----------------------------------------------

export function dateField(value = todayIso(), { quickChips = true } = {}) {
  const wrap = el('div', 'date-field');
  const input = el('input', 'input');
  input.type = 'date';
  input.value = value;
  wrap.append(input);
  if (quickChips) {
    const chips = el('div', 'date-quick');
    const mk = (label, offset) => {
      const b = el('button', 'chip chip-small', label);
      b.type = 'button';
      b.addEventListener('click', () => {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        input.value = [
          d.getFullYear(),
          String(d.getMonth() + 1).padStart(2, '0'),
          String(d.getDate()).padStart(2, '0'),
        ].join('-');
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      return b;
    };
    chips.append(mk(t('common.today'), 0), mk(t('common.yesterday'), -1));
    wrap.append(chips);
  }
  wrap.input = input;
  return wrap;
}

// --- Form submission ------------------------------------------------------------
// Both of these were local to views/add.js until the investment form needed
// the same two behaviours. Neither knows anything about a record type.

// Runs the checks, marks failing fields inline, announces via toast (alert
// live region) and moves focus to the first invalid control.
// checks: [ [field, ok, message], ... ] — field may be null (not rendered yet).
export function validate(checks) {
  for (const [f] of checks) f?.clearError();
  const failed = checks.filter(([f, ok]) => f && !ok);
  for (const [f, , message] of failed) f.setError(message);
  if (!failed.length) return true;
  toast(failed.length === 1
    ? failed[0][2]
    : t('form.checkFields', { count: failed.length }), 'err');
  failed[0][0].focusControl();
  return false;
}

// Disables the button for the duration of the async save: a double tap
// must not run the write twice.
export function guardedSave(button, fn) {
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await fn();
    } finally {
      button.disabled = false;
    }
  });
}

// --- Bottom sheet (mobile) / side drawer (desktop) ------------------------------

export function openSheet(title, contentEl, { onClose } = {}) {
  const dialog = el('dialog', 'sheet');
  const header = el('div', 'sheet-header');
  header.append(el('div', 'sheet-grab'), el('h2', 'sheet-title', title));
  const closeBtn = el('button', 'sheet-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('common.close'));
  closeBtn.addEventListener('click', () => dialog.close());
  header.append(closeBtn);
  const body = el('div', 'sheet-body');
  body.append(contentEl);
  dialog.append(header, body);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close(); // backdrop click
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (onClose) onClose();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
