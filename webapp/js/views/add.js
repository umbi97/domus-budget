// Interfaccia 1 — Inserimento: Entrata/Uscita, Fattura, Contratto.
// Form builders are exported so Movimenti reuses them for editing.

import { getLive, putLocal, deviceId, canEdit } from '../db.js';
import { requestSync } from '../sync.js';
import { getTaxonomy, getCategoryMeta } from '../taxonomy.js';
import { materializeDue } from '../recurring.js';
import {
  el, field, segmented, chipSelect, autocomplete, amountField, dateField,
} from '../components.js';
import {
  transactionSubjects, descriptionsForSubject, invoiceSubjectsForUser,
  invoiceNotesForUser, contractorsForUser, contractNotesForUser,
  nextInvoiceNumber, lastCategoryForPair,
} from '../data.js';
import { buildRenewalBanner } from './recurrences.js';
import { uuid, nowIso, todayIso, splitEqually, toast } from '../util.js';

let activeType = 'movimento'; // remembered within the session

const TYPE_OPTIONS = [
  { value: 'movimento', label: 'Entrata/Uscita' },
  { value: 'fattura', label: 'Fattura' },
  { value: 'contratto', label: 'Contratto' },
];

export async function renderAdd(container) {
  if (!await canEdit()) {
    container.append(buildReadOnlyCard());
    return;
  }
  const users = await getLive('users');

  if (users.length === 0) {
    const banner = el('div', 'banner');
    banner.innerHTML =
      'Per iniziare, aggiungi i membri della famiglia in ' +
      '<a href="#/settings">Impostazioni</a>.';
    container.append(banner);
  }

  // Recurrences about to stop: this is the screen the family opens every day,
  // so it is where the notice has the best chance of being seen in time.
  const noticeHost = el('div');
  const drawNotice = async () => {
    noticeHost.innerHTML = '';
    const banner = await buildRenewalBanner(() => drawNotice());
    if (banner) noticeHost.append(banner);
  };
  container.append(noticeHost);
  await drawNotice();

  const formHost = el('div');
  const drawForm = async () => {
    formHost.innerHTML = '';
    const form = await buildRecordForm(activeType, null, (message) => {
      toast(message || 'Salvato ✓');
      drawForm(); // fresh form for the next entry
    });
    formHost.append(form);
  };

  container.append(
    segmented(TYPE_OPTIONS, activeType, (value) => {
      activeType = value;
      drawForm();
    }),
    formHost,
  );
  await drawForm();
}

// Read-only access: the entry form is stated as absent, not shown disabled.
// The data is all there to consult — only writing is somebody else's.
function buildReadOnlyCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Bilancio in sola lettura'));
  card.append(Object.assign(el('p', 'muted'), {
    textContent:
      'Il codice con cui questo dispositivo è collegato consente di '
      + 'consultare il bilancio, non di modificarlo. Movimenti e statistiche '
      + 'restano completi e aggiornati. Per registrare movimenti serve un '
      + 'codice con permesso di modifica.',
  }));
  return card;
}

// Builds the entry/edit form for one record type.
// existing = row being edited (null for a new record).
export async function buildRecordForm(type, existing, onSaved) {
  if (type === 'movimento') return buildMovimentoForm(existing, onSaved);
  if (type === 'fattura') return buildFatturaForm(existing, onSaved);
  return buildContrattoForm(existing, onSaved);
}

function metaFor(existing) {
  return {
    id: existing ? existing.id : uuid(),
    created_at: existing ? existing.created_at : nowIso(),
    updated_at: nowIso(),
    deleted: 0,
  };
}

function userOptions(users) {
  return users.map((u) => ({ value: u.id, label: u.name }));
}

// Runs the checks, marks failing fields inline, announces via toast (alert
// live region) and moves focus to the first invalid control.
// checks: [ [field, ok, message], ... ] — field may be null (not rendered yet).
function validate(checks) {
  for (const [f] of checks) f?.clearError();
  const failed = checks.filter(([f, ok]) => f && !ok);
  for (const [f, , message] of failed) f.setError(message);
  if (!failed.length) return true;
  toast(failed.length === 1
    ? failed[0][2]
    : `Controlla i ${failed.length} campi evidenziati`, 'err');
  failed[0][0].focusControl();
  return false;
}

// Disables the button for the duration of the async save: a double tap
// must not run the write twice.
function guardedSave(button, fn) {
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

// "Ripeti" control, offered on new records only: cadence + optional end date.
// Editing an existing record (including a generated occurrence) never shows it.
function repeatControl() {
  const state = { frequency: 'none' };
  const wrap = el('div');
  const endDate = dateField('', { quickChips: false });
  const endHost = el('div', 'hidden-block');
  endHost.style.marginTop = '8px';
  endHost.append(field('Fine ripetizione (opzionale)', endDate,
    'Lascia vuoto per ripetere senza scadenza. Le prossime occorrenze ' +
    'verranno registrate automaticamente.'));
  wrap.append(segmented(
    [
      { value: 'none', label: 'No' },
      { value: 'weekly', label: 'Settimanale' },
      { value: 'monthly', label: 'Mensile' },
      { value: 'annual', label: 'Annuale' },
    ],
    state.frequency,
    (v) => {
      state.frequency = v;
      endHost.classList.toggle('hidden-block', v === 'none');
    },
  ), endHost);
  return {
    field: field('Ripeti', wrap),
    state,
    endDate,
    validEnd: (startDate) => state.frequency === 'none'
      || !endDate.input.value || endDate.input.value >= startDate,
  };
}

// Saves the recurrence template and immediately registers every occurrence
// due so far (the backdated ones included) via the shared materializer.
async function saveRecurrence(repeat, recordType, startDate, template) {
  await putLocal('recurrences', {
    id: uuid(),
    created_at: nowIso(),
    updated_at: nowIso(),
    deleted: 0,
    record_type: recordType,
    frequency: repeat.state.frequency,
    start_date: startDate,
    end_date: repeat.endDate.input.value || null,
    resume_date: null,
    active: 1,
    template,
    device_id: await deviceIdCached(),
  });
  await materializeDue();
  requestSync();
}

// --- Entrata/Uscita -----------------------------------------------------------

async function buildMovimentoForm(existing, onSaved) {
  const [users, taxonomy, catMeta] = await Promise.all([
    getLive('users'), getTaxonomy(), getCategoryMeta(),
  ]);
  const card = el('div', 'card');

  const state = {
    direction: existing ? existing.direction : 'expense',
    category: existing ? existing.category : null,
    subcategory: existing ? existing.subcategory : null,
    userIds: existing
      ? existing.shares.map((s) => s.user_id)
      : users.map((u) => u.id), // whole family is the common case
  };

  const directionCtl = segmented(
    [
      { value: 'expense', label: 'Uscita' },
      { value: 'income', label: 'Entrata' },
    ],
    state.direction,
    (v) => { state.direction = v; },
    'segmented-inout',
  );

  const amount = amountField(
    existing ? String(existing.amount_cents / 100).replace('.', ',') : '',
  );
  const date = dateField(existing ? existing.date : todayIso());

  const subject = autocomplete({
    placeholder: 'es. Esselunga',
    value: existing ? existing.subject : '',
    getSuggestions: (q) => transactionSubjects(q),
    onPick: () => suggestCategory(),
  });
  const description = autocomplete({
    placeholder: 'es. Spesa settimanale',
    value: existing ? existing.description : '',
    getSuggestions: (q) =>
      subject.input.value.trim()
        ? descriptionsForSubject(subject.input.value, q)
        : transactionsAllDescriptions(q),
    onPick: () => suggestCategory(),
  });
  // Typed by hand rather than picked: 'change' fires once the value is
  // committed (blur or Enter), never on every keystroke.
  subject.input.addEventListener('change', () => suggestCategory());
  description.input.addEventListener('change', () => suggestCategory());

  const subcatHost = el('div');
  let fSubcat = null;
  const drawSubcats = () => {
    subcatHost.innerHTML = '';
    fSubcat = null;
    if (!state.category) return;
    fSubcat = field('Sottocategoria', chipSelect({
      options: taxonomy[state.category].map((s) => ({ value: s, label: s })),
      value: state.subcategory,
      onChange: (v) => {
        state.subcategory = v;
        fSubcat.clearError();
        cancelSuggestion();
      },
    }));
    subcatHost.append(fSubcat);
  };
  const categoryCtl = chipSelect({
    options: Object.keys(taxonomy).map((c) => ({
      value: c, label: c, icon: catMeta.get(c)?.icon,
    })),
    value: state.category,
    onChange: (v) => {
      state.category = v;
      state.subcategory = null;
      fCategoria.clearError();
      cancelSuggestion(); // a manual pick supersedes the suggestion
      drawSubcats();
    },
  });
  drawSubcats();

  const usersCtl = chipSelect({
    options: userOptions(users),
    multi: true,
    value: state.userIds,
    onChange: (v) => {
      state.userIds = v;
      fUtente.clearError();
    },
  });

  const fImporto = field('Importo', amount);
  const fData = field('Data', date);
  const fCategoria = field('Categoria', categoryCtl);
  const fUtente = field('Utente', usersCtl,
    'Con più utenti l’importo è diviso in parti uguali.');
  amount.input.addEventListener('input', () => fImporto.clearError());
  date.input.addEventListener('change', () => fData.clearError());

  // --- Categoria suggerita dalla coppia Soggetto + Descrizione ---------------
  // Whenever the user settles on a Subject+Description pair already used
  // before, category and subcategory are filled in with the ones chosen last
  // time. It runs on user action only (a pick from the list, or text committed
  // by hand): opening an existing movement for editing never touches its
  // saved category.
  let suggestionNote = null;
  let suggestionSeq = 0;

  function clearSuggestionNote() {
    suggestionNote?.remove();
    suggestionNote = null;
  }

  // A manual pick wins over any lookup still in flight: moving from the
  // description field to a chip fires 'change' on the way (blur), and its
  // result would otherwise land after the tap and undo it.
  function cancelSuggestion() {
    suggestionSeq += 1;
    clearSuggestionNote();
  }

  async function suggestCategory() {
    const token = ++suggestionSeq;
    const match = await lastCategoryForPair(
      subject.input.value, description.input.value,
    );
    // a newer lookup started while this one was reading IndexedDB
    if (token !== suggestionSeq) return;
    // No precedent — or the stored category was deleted from the taxonomy
    // meanwhile, so there is no chip to select. The current selection stays,
    // but the note must go: it no longer describes this pair.
    if (!match || !taxonomy[match.category]) {
      clearSuggestionNote();
      return;
    }

    state.category = match.category;
    state.subcategory = taxonomy[match.category].includes(match.subcategory)
      ? match.subcategory
      : null;
    categoryCtl.setValue(state.category);
    fCategoria.clearError();
    drawSubcats();

    clearSuggestionNote();
    suggestionNote = el('span', 'field-hint',
      'Suggerita dall’ultimo movimento con lo stesso soggetto e descrizione.');
    fCategoria.append(suggestionNote);
  }

  const repeat = existing ? null : repeatControl();

  const save = el('button', 'btn btn-primary', existing ? 'Salva modifiche' : 'Salva');
  save.type = 'button';
  save.disabled = users.length === 0;
  guardedSave(save, async () => {
    const cents = amount.getCents();
    const ok = validate([
      [fImporto, cents !== null && cents > 0, 'Inserisci un importo maggiore di zero.'],
      [fData, !!date.input.value, 'Seleziona la data.'],
      [fCategoria, !!state.category, 'Seleziona una categoria.'],
      [fSubcat, !!state.subcategory, 'Seleziona una sottocategoria.'],
      [fUtente, state.userIds.length > 0, 'Seleziona almeno un utente.'],
      [repeat?.field, !repeat || repeat.validEnd(date.input.value),
        'La fine ripetizione deve essere successiva alla data.'],
    ]);
    if (!ok) return;

    if (repeat && repeat.state.frequency !== 'none') {
      await saveRecurrence(repeat, 'transaction', date.input.value, {
        amount_cents: cents,
        direction: state.direction,
        subject: subject.input.value.trim(),
        description: description.input.value.trim(),
        category: state.category,
        subcategory: state.subcategory,
        user_ids: state.userIds,
      });
      onSaved('Ricorrenza creata ✓');
      return;
    }

    await putLocal('transactions', {
      ...metaFor(existing),
      date: date.input.value,
      amount_cents: cents,
      direction: state.direction,
      subject: subject.input.value.trim(),
      description: description.input.value.trim(),
      category: state.category,
      subcategory: state.subcategory,
      shares: splitEqually(cents, state.userIds),
      device_id: await deviceIdCached(),
    });
    requestSync();
    onSaved();
  });

  card.append(
    field('Entrata / Uscita', directionCtl),
    fImporto,
    fData,
    field('Soggetto', subject),
    field('Descrizione', description),
    fCategoria,
    subcatHost,
    fUtente,
  );
  if (repeat) card.append(repeat.field);
  card.append(save);
  return card;
}

async function transactionsAllDescriptions(query) {
  const rows = await getLive('transactions');
  const seen = new Map();
  for (const r of rows) {
    const v = (r.description || '').trim();
    if (v) seen.set(v, (seen.get(v) || 0) + 1);
  }
  const q = query.toLowerCase();
  return [...seen.entries()]
    .filter(([v]) => v.toLowerCase().includes(q))
    .sort((a, b) => b[1] - a[1])
    .map(([v]) => v)
    .slice(0, 8);
}

// --- Fattura -------------------------------------------------------------------

async function buildFatturaForm(existing, onSaved) {
  const users = await getLive('users');
  const card = el('div', 'card');

  const state = {
    userId: existing ? existing.user_id : (users[0] ? users[0].id : null),
    invoiceType: existing ? existing.invoice_type : 'electronic',
    numberEdited: !!existing,
  };

  const issueDate = dateField(existing ? existing.issue_date : todayIso());

  const numberInput = el('input', 'input');
  numberInput.type = 'number';
  numberInput.min = '1';
  numberInput.value = existing ? existing.number : '';
  numberInput.addEventListener('input', () => {
    state.numberEdited = true;
    fNumero.clearError();
  });

  const proposeNumber = async () => {
    if (state.numberEdited || !state.userId) return;
    const year = Number((issueDate.input.value || todayIso()).slice(0, 4));
    numberInput.value = await nextInvoiceNumber(
      state.userId, year, existing ? existing.id : null,
    );
  };
  issueDate.input.addEventListener('change', proposeNumber);

  const subject = autocomplete({
    placeholder: 'Destinatario della fattura',
    value: existing ? existing.subject : '',
    getSuggestions: (q) =>
      state.userId ? invoiceSubjectsForUser(state.userId, q) : [],
  });
  const notes = autocomplete({
    placeholder: 'Note',
    value: existing ? existing.notes : '',
    getSuggestions: (q) =>
      state.userId ? invoiceNotesForUser(state.userId, q) : [],
  });

  const usersCtl = chipSelect({
    options: userOptions(users),
    value: state.userId,
    onChange: (v) => {
      state.userId = v;
      fUtente.clearError();
      proposeNumber();
    },
  });

  const typeCtl = segmented(
    [
      { value: 'electronic', label: 'Elettronica' },
      { value: 'manual', label: 'Manuale' },
    ],
    state.invoiceType,
    (v) => { state.invoiceType = v; },
  );

  const amount = amountField(
    existing ? String(existing.amount_cents / 100).replace('.', ',') : '',
  );

  // Payment: unpaid by default; the date appears when "Pagata" is on.
  const paidWrap = el('div');
  const paidToggle = segmented(
    [
      { value: 'unpaid', label: 'Non pagata' },
      { value: 'paid', label: 'Pagata' },
    ],
    existing && existing.payment_date ? 'paid' : 'unpaid',
    (v) => paymentHost.classList.toggle('hidden-block', v === 'unpaid'),
  );
  const paymentDate = dateField(
    existing && existing.payment_date ? existing.payment_date : todayIso(),
    { quickChips: false },
  );
  const paymentHost = el('div');
  paymentHost.style.marginTop = '8px';
  paymentHost.append(paymentDate);
  if (!(existing && existing.payment_date)) {
    paymentHost.classList.add('hidden-block');
  }
  paidWrap.append(paidToggle, paymentHost);

  const fUtente = field('Utente', usersCtl);
  const fEmissione = field('Data di emissione', issueDate);
  const fNumero = field('Numero fattura', numberInput,
    'Proposto automaticamente: progressivo per utente e anno.');
  const fImporto = field('Importo', amount);
  const fPagamento = field('Pagamento', paidWrap);
  issueDate.input.addEventListener('change', () => fEmissione.clearError());
  amount.input.addEventListener('input', () => fImporto.clearError());
  paymentDate.input.addEventListener('change', () => fPagamento.clearError());

  const repeat = existing ? null : repeatControl();

  const save = el('button', 'btn btn-primary', existing ? 'Salva modifiche' : 'Salva');
  save.type = 'button';
  save.disabled = users.length === 0;
  guardedSave(save, async () => {
    const cents = amount.getCents();
    const number = Number(numberInput.value);
    const isPaid = paidWrap.querySelector('.segment.active').dataset.value === 'paid';
    const ok = validate([
      [fUtente, !!state.userId, 'Seleziona l’utente.'],
      [fNumero, Number.isInteger(number) && number > 0, 'Inserisci un numero fattura valido.'],
      [fEmissione, !!issueDate.input.value, 'Seleziona la data di emissione.'],
      [fImporto, cents !== null && cents > 0, 'Inserisci un importo maggiore di zero.'],
      [fPagamento, !isPaid || !!paymentDate.input.value, 'Seleziona la data di pagamento.'],
      [repeat?.field, !repeat || repeat.validEnd(issueDate.input.value),
        'La fine ripetizione deve essere successiva alla data di emissione.'],
    ]);
    if (!ok) return;

    if (repeat && repeat.state.frequency !== 'none') {
      // number and year are computed per occurrence (progressive per user
      // and year); generated invoices start unpaid.
      await saveRecurrence(repeat, 'invoice', issueDate.input.value, {
        user_id: state.userId,
        invoice_type: state.invoiceType,
        amount_cents: cents,
        subject: subject.input.value.trim(),
        notes: notes.input.value.trim(),
      });
      onSaved('Ricorrenza creata ✓');
      return;
    }

    await putLocal('invoices', {
      ...metaFor(existing),
      user_id: state.userId,
      year: Number(issueDate.input.value.slice(0, 4)),
      number,
      invoice_type: state.invoiceType,
      issue_date: issueDate.input.value,
      amount_cents: cents,
      subject: subject.input.value.trim(),
      payment_date: isPaid ? paymentDate.input.value : null,
      notes: notes.input.value.trim(),
      device_id: await deviceIdCached(),
    });
    requestSync();
    onSaved();
  });

  card.append(
    fUtente,
    fEmissione,
    fNumero,
    field('Tipo di fattura', typeCtl),
    fImporto,
    field('Soggetto', subject),
    fPagamento,
    field('Note', notes),
  );
  if (repeat) card.append(repeat.field);
  card.append(save);
  await proposeNumber();
  return card;
}

// --- Contratto -------------------------------------------------------------------

async function buildContrattoForm(existing, onSaved) {
  const users = await getLive('users');
  const card = el('div', 'card');

  const state = {
    userId: existing ? existing.user_id : (users[0] ? users[0].id : null),
  };

  const usersCtl = chipSelect({
    options: userOptions(users),
    value: state.userId,
    onChange: (v) => {
      state.userId = v;
      fUtente.clearError();
    },
  });
  const paymentDate = dateField(existing ? existing.payment_date : todayIso());
  const amount = amountField(
    existing ? String(existing.amount_cents / 100).replace('.', ',') : '',
  );
  const contractor = autocomplete({
    placeholder: 'Contraente',
    value: existing ? existing.contractor : '',
    getSuggestions: (q) =>
      state.userId ? contractorsForUser(state.userId, q) : [],
  });
  const notes = autocomplete({
    placeholder: 'Note',
    value: existing ? existing.notes : '',
    getSuggestions: (q) =>
      state.userId ? contractNotesForUser(state.userId, q) : [],
  });

  const fUtente = field('Utente', usersCtl);
  const fData = field('Data di pagamento', paymentDate);
  const fImporto = field('Importo', amount);
  paymentDate.input.addEventListener('change', () => fData.clearError());
  amount.input.addEventListener('input', () => fImporto.clearError());
  const repeat = existing ? null : repeatControl();

  const save = el('button', 'btn btn-primary', existing ? 'Salva modifiche' : 'Salva');
  save.type = 'button';
  save.disabled = users.length === 0;
  guardedSave(save, async () => {
    const cents = amount.getCents();
    const ok = validate([
      [fUtente, !!state.userId, 'Seleziona l’utente.'],
      [fData, !!paymentDate.input.value, 'Seleziona la data di pagamento.'],
      [fImporto, cents !== null && cents > 0, 'Inserisci un importo maggiore di zero.'],
      [repeat?.field, !repeat || repeat.validEnd(paymentDate.input.value),
        'La fine ripetizione deve essere successiva alla data di pagamento.'],
    ]);
    if (!ok) return;

    if (repeat && repeat.state.frequency !== 'none') {
      await saveRecurrence(repeat, 'contract', paymentDate.input.value, {
        user_id: state.userId,
        amount_cents: cents,
        contractor: contractor.input.value.trim(),
        notes: notes.input.value.trim(),
      });
      onSaved('Ricorrenza creata ✓');
      return;
    }

    await putLocal('contracts', {
      ...metaFor(existing),
      user_id: state.userId,
      payment_date: paymentDate.input.value,
      amount_cents: cents,
      contractor: contractor.input.value.trim(),
      notes: notes.input.value.trim(),
      device_id: await deviceIdCached(),
    });
    requestSync();
    onSaved();
  });

  card.append(
    fUtente,
    fData,
    fImporto,
    field('Contraente', contractor),
    field('Note', notes),
  );
  if (repeat) card.append(repeat.field);
  card.append(save);
  return card;
}

// --- shared -----------------------------------------------------------------------

async function deviceIdCached() {
  return deviceId(); // db.js memoises the value in the meta store
}
