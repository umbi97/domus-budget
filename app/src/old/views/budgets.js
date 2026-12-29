// Budget switcher, pairing sheet and first-run screen.
//
// Budget names come from a remote server: they go into the DOM as text and
// never as markup.

import {
  listBudgets, activeBudget, setActiveBudget, removeBudget, pendingCountFor,
} from '../../core/db.js';
import { el, field, openSheet, guardedSave } from '../components.js';
import {
  pairBudget, requestPairing, opensAnother, attachPaired, addPaired, PairError,
} from '../../core/pairing.js';
import { toast } from '../../core/util.js';
import { t } from '../../core/i18n.js';

// Shown to whoever administers the server, in `manage.py devices`. It is
// sent at pairing time, so it is spelled in the language this device is set
// to and does not follow later changes.
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return t('budgets.device.iphone');
  if (/iPad/.test(ua)) return t('budgets.device.ipad');
  if (/Android/.test(ua)) return t('budgets.device.android');
  if (/Windows/.test(ua)) return t('budgets.device.windows');
  if (/Mac/.test(ua)) return t('budgets.device.mac');
  return t('budgets.device.other');
}

// --- the pairing form, shared by the sheet and the first-run screen -------

function buildPairForm({
  onDone, submit: doPair = pairBudget, address = '',
  submitLabel = t('budgets.connect'),
}) {
  const wrap = el('div');

  const addressInput = el('input', 'input');
  addressInput.type = 'text';
  addressInput.value = address;
  addressInput.placeholder = '192.168.1.50:8321';
  addressInput.autocapitalize = 'off';
  addressInput.autocorrect = 'off';
  addressInput.spellcheck = false;
  const addressField = field(t('budgets.addressLabel'), addressInput,
    t('budgets.addressHint'));

  const codeInput = el('input', 'input');
  codeInput.type = 'text';
  codeInput.placeholder = 'ABCD-EFGH';
  codeInput.autocapitalize = 'characters';
  codeInput.autocorrect = 'off';
  codeInput.spellcheck = false;
  const codeField = field(t('budgets.codeLabel'), codeInput,
    t('budgets.codeHint'));

  const submit = el('button', 'btn btn-primary btn-block', submitLabel);
  submit.type = 'submit';

  const form = el('form', 'pair-form');
  form.append(addressField, codeField, submit);
  wrap.append(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    addressField.clearError();
    codeField.clearError();
    submit.disabled = true;
    submit.textContent = t('budgets.connecting');
    try {
      const budget = await doPair(
        addressInput.value, codeInput.value, deviceName());
      onDone(budget);
    } catch (err) {
      const target = err instanceof PairError && err.kind === 'code'
        ? codeField : addressField;
      target.setError(err.message || t('pairing.failed'));
      target.focusControl();
    } finally {
      submit.disabled = false;
      submit.textContent = submitLabel;
    }
  });

  wrap.focusFirst = () => (address ? codeInput : addressInput).focus();
  return wrap;
}

export function openAddBudgetSheet() {
  const content = buildPairForm({
    onDone: (budget) => setActiveBudget(budget.key),
  });
  const dialog = openSheet(t('budgets.addTitle'), content);
  content.focusFirst();
  return dialog;
}

// A budget this device holds data for but has no code for: the replica from
// before access codes existed, or one whose code was revoked. The code is
// attached to that replica, so nothing already on the device is lost.
export async function openAttachCodeSheet(budget = null) {
  const target = budget || await activeBudget();
  const content = el('div');
  const intro = el('p', 'muted small');
  intro.textContent = target.revoked
    ? t('budgets.revokedIntro')
    : t('budgets.noCodeIntro');
  const form = buildPairForm({
    address: new URL(target.base_url).host,
    submit: async (base, code, name) => {
      const paired = await requestPairing(base, code, name);
      if (!opensAnother(target, paired)) return attachPaired(target, paired);
      dialog.close();
      openAnotherBudgetSheet(target, paired);
      return null;
    },
    submitLabel: t('budgets.connect'),
    onDone: (budget) => { if (budget) location.reload(); },
  });
  content.append(intro, form);
  const dialog = openSheet(t('budgets.enterCodeTitle'), content);
  form.focusFirst(); // the address is already known: land on the code
  return dialog;
}

// --- switcher -------------------------------------------------------------

export async function openBudgetSwitcher() {
  const [budgets, active] = await Promise.all([listBudgets(), activeBudget()]);
  const content = el('div');
  const list = el('div', 'budget-list');
  content.append(list);

  const paint = async () => {
    list.innerHTML = '';
    for (const budget of await listBudgets()) {
      const current = active && budget.key === active.key;
      const row = el('div', `budget-row${current ? ' current' : ''}`);

      const pick = el('button', 'budget-pick');
      pick.type = 'button';
      const name = el('div', 'row-title');
      name.textContent = budget.name || t('app.defaultBudgetName');
      const sub = el('div', 'row-sub');
      const pending = await pendingCountFor(budget.key);
      const bits = [t(`role.${budget.role || 'editor'}`)];
      if (!budget.token) bits.push(t('budgets.codeRequired'));
      else if (budget.revoked) bits.push(t('budgets.accessRevoked'));
      if (pending > 0) bits.push(t('budgets.pending', { count: pending }));
      bits.push(new URL(budget.base_url).host);
      sub.textContent = bits.join(' · ');
      pick.append(name, sub);
      if (current) {
        pick.setAttribute('aria-current', 'true');
        pick.disabled = true;
      } else {
        pick.addEventListener('click', () => setActiveBudget(budget.key));
      }

      row.append(pick);
      if (!budget.token || budget.revoked) {
        const attach = el('button', 'btn btn-ghost btn-small',
          t('budgets.enterCode'));
        attach.type = 'button';
        attach.addEventListener('click', () => {
          dialog.close();
          openAttachCodeSheet(budget);
        });
        row.append(attach);
      }
      const remove = el('button', 'btn btn-ghost btn-small',
        t('budgets.remove'));
      remove.type = 'button';
      remove.addEventListener('click', () => confirmRemove(budget, paint));
      row.append(remove);
      list.append(row);
    }
  };
  await paint();

  const note = el('p', 'muted small');
  note.textContent = t('budgets.switcherNote');

  const addBtn = el('button', 'btn btn-secondary btn-block',
    t('budgets.addAnother'));
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    dialog.close();
    openAddBudgetSheet();
  });

  content.append(note, addBtn);
  const dialog = openSheet(t('budgets.switcherTitle'), content);
  return dialog;
}

// The code is for another budget than the one on this device. Usually it is just
// that: somebody was given access to a second one. But it is also what the
// household gets when the server's disk is gone and a new budget was made, and
// then this device holds the only copy of everything.
function openAnotherBudgetSheet(target, paired) {
  const content = el('div');
  const names = { other: paired.name, name: target.name };
  const choice = (label, className, hint, act) => {
    const button = el('button', `btn ${className} btn-block`, label);
    button.type = 'button';
    guardedSave(button, act);
    content.append(button, el('p', 'muted small', hint));
  };
  content.append(el('p', '', t('budgets.another.body', names)));
  choice(t('budgets.another.add'), 'btn-primary',
    t('budgets.another.addHint', names),
    async () => setActiveBudget((await addPaired(paired)).key));
  choice(t('budgets.another.fill'), 'btn-secondary',
    t('budgets.another.fillHint', names),
    async () => { await attachPaired(target, paired); location.reload(); });
  openSheet(t('budgets.another.title'), content);
}

function confirmRemove(budget, onDone) {
  const content = el('div');
  const text = el('p');
  text.textContent = t('budgets.removeConfirm', { name: budget.name });
  const actions = el('div', 'form-actions');
  const cancel = el('button', 'btn btn-secondary', t('common.cancel'));
  cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const confirm = el('button', 'btn btn-danger', t('budgets.remove'));
  confirm.type = 'button';
  confirm.addEventListener('click', async () => {
    const active = await activeBudget();
    await removeBudget(budget.key);
    if (active && active.key === budget.key) {
      location.reload(); // the active replica just went away
      return;
    }
    dialog.close();
    toast(t('budgets.removed', { name: budget.name }));
    onDone();
  });
  actions.append(cancel, confirm);
  content.append(text, actions);
  const dialog = openSheet(t('budgets.removeTitle'), content);
}

// --- first run ------------------------------------------------------------

// A full-page view, not a modal: sheets are where records are edited, and
// there is nothing behind this one to go back to.
export function renderOnboarding(container) {
  const wrap = el('div', 'onboarding');
  // The one screen where the mark earns its place: it is what tells someone
  // the address they are about to type belongs to this app. Reuses the icon
  // already in the shell cache, so it costs no new file and no SHELL entry.
  const mark = el('img', 'onboarding-mark');
  mark.src = '/icons/icon.svg';
  mark.alt = ''; // decorative: the title below names the app
  mark.width = 72;
  mark.height = 72;
  wrap.append(mark);
  wrap.append(el('h2', 'onboarding-title', t('budgets.onboardingTitle')));
  const intro = el('p', 'muted');
  intro.textContent = t('budgets.onboardingIntro');
  wrap.append(intro);

  const form = buildPairForm({ onDone: (b) => setActiveBudget(b.key) });
  wrap.append(form);
  container.append(wrap);
  form.focusFirst();
}
