// Budget switcher, pairing sheet and first-run screen.
//
// Budget names come from a remote server: they go into the DOM as text and
// never as markup.

import {
  listBudgets, activeBudget, setActiveBudget, removeBudget, pendingCountFor,
} from '../db.js';
import { el, field, openSheet } from '../components.js';
import { pairBudget, attachCode, PairError } from '../pairing.js';
import { toast } from '../util.js';

const ROLE_LABEL = { editor: 'Modifica', viewer: 'Sola lettura' };

function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'PC Windows';
  if (/Mac/.test(ua)) return 'Mac';
  return 'Dispositivo';
}

// --- the pairing form, shared by the sheet and the first-run screen -------

function buildPairForm({
  onDone, submit: doPair = pairBudget, address = '',
  submitLabel = 'Collega bilancio',
}) {
  const wrap = el('div');

  const addressInput = el('input', 'input');
  addressInput.type = 'text';
  addressInput.value = address;
  addressInput.placeholder = '192.168.1.50:8321';
  addressInput.autocapitalize = 'off';
  addressInput.autocorrect = 'off';
  addressInput.spellcheck = false;
  const addressField = field('Indirizzo del server', addressInput,
    'Lo stesso indirizzo con cui apri l\'app in casa.');

  const codeInput = el('input', 'input');
  codeInput.type = 'text';
  codeInput.placeholder = 'ABCD-EFGH';
  codeInput.autocapitalize = 'characters';
  codeInput.autocorrect = 'off';
  codeInput.spellcheck = false;
  const codeField = field('Codice di accesso', codeInput,
    'Te lo consegna chi amministra il bilancio.');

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
    submit.textContent = 'Collegamento…';
    try {
      const budget = await doPair(
        addressInput.value, codeInput.value, deviceName());
      onDone(budget);
    } catch (err) {
      const target = err instanceof PairError && err.kind === 'code'
        ? codeField : addressField;
      target.setError(err.message || 'Collegamento non riuscito.');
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
  const dialog = openSheet('Aggiungi bilancio', content);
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
    ? 'L\'accesso di questo dispositivo è stato revocato. Inserisci un codice '
      + 'valido per riprendere la sincronizzazione: i dati già presenti qui '
      + 'restano al loro posto.'
    : 'Questo bilancio è già su questo dispositivo ma non ha ancora un codice '
      + 'di accesso. Inseriscilo per riprendere a sincronizzare: i dati già '
      + 'presenti qui restano al loro posto.';
  const form = buildPairForm({
    address: new URL(target.base_url).host,
    submit: (base, code, name) => attachCode(target, base, code, name),
    submitLabel: 'Collega bilancio',
    onDone: () => location.reload(),
  });
  content.append(intro, form);
  const dialog = openSheet('Inserisci il codice', content);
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
      name.textContent = budget.name || 'Bilancio';
      const sub = el('div', 'row-sub');
      const pending = await pendingCountFor(budget.key);
      const bits = [ROLE_LABEL[budget.role] || 'Modifica'];
      if (!budget.token) bits.push('codice richiesto');
      else if (budget.revoked) bits.push('accesso revocato');
      if (pending > 0) bits.push(`${pending} in attesa`);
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
        const attach = el('button', 'btn btn-ghost btn-small', 'Inserisci codice');
        attach.type = 'button';
        attach.addEventListener('click', () => {
          dialog.close();
          openAttachCodeSheet(budget);
        });
        row.append(attach);
      }
      const remove = el('button', 'btn btn-ghost btn-small', 'Rimuovi');
      remove.type = 'button';
      remove.addEventListener('click', () => confirmRemove(budget, paint));
      row.append(remove);
      list.append(row);
    }
  };
  await paint();

  const note = el('p', 'muted small');
  note.textContent =
    'Ogni bilancio tiene una copia dei propri dati su questo dispositivo. '
    + 'Rimuoverlo cancella quella copia da qui, non dal server.';

  const addBtn = el('button', 'btn btn-secondary btn-block',
    '+ Aggiungi bilancio');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    dialog.close();
    openAddBudgetSheet();
  });

  content.append(note, addBtn);
  const dialog = openSheet('Bilanci', content);
  return dialog;
}

function confirmRemove(budget, onDone) {
  const content = el('div');
  const text = el('p');
  text.textContent =
    `Rimuovere «${budget.name}» da questo dispositivo? I dati scaricati `
    + 'vengono cancellati da qui. Il bilancio resta intatto sul server e '
    + 'potrai ricollegarlo con lo stesso codice.';
  const actions = el('div', 'form-actions');
  const cancel = el('button', 'btn btn-secondary', 'Annulla');
  cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const confirm = el('button', 'btn btn-danger', 'Rimuovi');
  confirm.type = 'button';
  confirm.addEventListener('click', async () => {
    const active = await activeBudget();
    await removeBudget(budget.key);
    if (active && active.key === budget.key) {
      location.reload(); // the active replica just went away
      return;
    }
    dialog.close();
    toast(`${budget.name} rimosso`);
    onDone();
  });
  actions.append(cancel, confirm);
  content.append(text, actions);
  const dialog = openSheet('Rimuovi bilancio', content);
}

// --- first run ------------------------------------------------------------

// A full-page view, not a modal: sheets are where records are edited, and
// there is nothing behind this one to go back to.
export function renderOnboarding(container) {
  const wrap = el('div', 'onboarding');
  wrap.append(el('h2', 'onboarding-title', 'Collega un bilancio'));
  const intro = el('p', 'muted');
  intro.textContent =
    'I dati vivono sul server di casa. Indica dove si trova e inserisci il '
    + 'codice di accesso che hai ricevuto: da quel momento questo '
    + 'dispositivo ne tiene una copia completa e funziona anche senza rete.';
  wrap.append(intro);

  const form = buildPairForm({ onDone: (b) => setActiveBudget(b.key) });
  wrap.append(form);
  container.append(wrap);
  form.focusFirst();
}
