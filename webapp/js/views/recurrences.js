// Recurrences: the edit sheet (shared by Impostazioni and the expiry notice)
// and the notice itself.
//
// The sheet lives here rather than in settings.js so the notice can open
// the very same editor without a circular import between the two views.

import { getLive, putLocal, deviceId, canEdit } from '../db.js';
import { requestSync } from '../sync.js';
import { el, field, openSheet, dateField, amountField } from '../components.js';
import {
  nowIso, todayIso, formatMoney, formatDate, addMonths, toast,
} from '../util.js';
import {
  FREQUENCY_LABELS, nextOccurrence, lastOccurrence, needsRenewalReview,
  materializeDue,
} from '../recurring.js';
import {
  expiringRecurrences, snoozeRenewal, RENEWAL_ADVANCE_DAYS,
} from '../renewals.js';

export const RECORD_TYPE_LABELS = {
  transaction: 'Entrata/Uscita',
  invoice: 'Fattura',
  contract: 'Contratto',
};

export function recurrenceTitle(rec, userName) {
  const t = rec.template || {};
  if (rec.record_type === 'transaction') {
    return t.subject || t.description || `${t.category} · ${t.subcategory}`;
  }
  if (rec.record_type === 'invoice') {
    return t.subject
      ? `Fattura — ${t.subject}`
      : `Fattura di ${userName.get(t.user_id) || '?'}`;
  }
  return t.contractor || 'Contratto';
}

// A recurrence is "expiring" when its end is due within the notice window.
export function isExpiring(rec, today = todayIso()) {
  return needsRenewalReview(rec, today, RENEWAL_ADVANCE_DAYS);
}

// --- edit sheet ---------------------------------------------------------------

export function openRecurrenceSheet(rec, userName, onChanged) {
  const today = todayIso();
  const expiring = isExpiring(rec, today);
  // At the end of its run: the "suspend" wording would be wrong — there is
  // nothing left to suspend, the decision is whether to extend or close it.
  const atEnd = rec.active && (expiring || !nextOccurrence(rec, today));
  const last = lastOccurrence(rec);

  const content = el('div');
  if (expiring) {
    const notice = el('div', 'banner');
    notice.textContent = last
      ? `Ripetizione in scadenza: l’ultima occorrenza è il ${formatDate(last)}.`
        + ' Prolunga la fine ripetizione oppure concludi la ricorrenza.'
      : 'Questa ricorrenza non registrerà altre occorrenze.'
        + ' Prolunga la fine ripetizione oppure concludila.';
    content.append(notice);
  }
  content.append(Object.assign(el('p', 'muted small'), {
    textContent:
      `${RECORD_TYPE_LABELS[rec.record_type]} · ${FREQUENCY_LABELS[rec.frequency]}`
      + ` · dal ${formatDate(rec.start_date)}. Le modifiche valgono solo per le`
      + ' occorrenze future; quelle già registrate non cambiano.',
  }));

  const amount = amountField(
    String((rec.template?.amount_cents || 0) / 100).replace('.', ','),
  );
  const fImporto = field('Importo', amount);

  // End date plus one-tap extensions: renewing is the common answer to the
  // notice, and it shouldn't require opening a date picker.
  const endDate = dateField(rec.end_date || '', { quickChips: false });
  const quickRow = el('div', 'date-quick');
  const extendFrom = () => endDate.input.value || rec.end_date || today;
  const mkExtend = (label, months) => {
    const b = el('button', 'chip chip-small', label);
    b.type = 'button';
    b.addEventListener('click', () => {
      endDate.input.value = months === null ? '' : addMonths(extendFrom(), months);
      fFine.clearError();
    });
    return b;
  };
  quickRow.append(
    mkExtend('+6 mesi', 6), mkExtend('+1 anno', 12), mkExtend('Senza scadenza', null),
  );
  const endWrap = el('div');
  endWrap.append(endDate, quickRow);
  endWrap.input = endDate.input; // keeps the <label for> binding in field()
  const fFine = field('Fine ripetizione (opzionale)', endWrap,
    'Lascia vuoto per ripetere senza scadenza.');
  content.append(fImporto, fFine);

  const finish = async (message) => {
    requestSync();
    await materializeDue();
    toast(message);
    sheet.close();
    onChanged();
  };

  const saveBtn = el('button', 'btn btn-primary', 'Salva');
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', async () => {
    const cents = amount.getCents();
    if (cents === null || cents <= 0) {
      fImporto.setError('Inserisci un importo maggiore di zero.');
      return;
    }
    const end = endDate.input.value || null;
    if (end && end < rec.start_date) {
      fFine.setError('La fine deve essere successiva alla data di inizio.');
      return;
    }
    saveBtn.disabled = true;
    await putLocal('recurrences', {
      ...rec,
      end_date: end,
      template: { ...rec.template, amount_cents: cents },
      updated_at: nowIso(),
      device_id: await deviceId(),
    });
    await finish('Ricorrenza aggiornata ✓');
  });
  content.append(saveBtn);

  const toggleBtn = el('button', 'btn btn-secondary',
    rec.active ? (atEnd ? 'Concludi ricorrenza' : 'Sospendi') : 'Riattiva');
  toggleBtn.type = 'button';
  toggleBtn.style.marginTop = '8px';
  toggleBtn.addEventListener('click', async () => {
    toggleBtn.disabled = true;
    await putLocal('recurrences', {
      ...rec,
      active: rec.active ? 0 : 1,
      // reactivation resumes from today on every device: the suspended
      // period is never back-filled
      resume_date: rec.active ? rec.resume_date : todayIso(),
      updated_at: nowIso(),
      device_id: await deviceId(),
    });
    // Deactivating is synced, so the notice clears on every device at once.
    await finish(rec.active
      ? (atEnd ? 'Ricorrenza conclusa ✓' : 'Ricorrenza sospesa ✓')
      : 'Ricorrenza riattivata ✓');
  });
  content.append(toggleBtn);

  const deleteBtn = el('button', 'btn btn-danger', 'Elimina ricorrenza');
  deleteBtn.type = 'button';
  deleteBtn.style.marginTop = '8px';
  deleteBtn.addEventListener('click', async () => {
    deleteBtn.disabled = true;
    await putLocal('recurrences', {
      ...rec,
      deleted: 1,
      updated_at: nowIso(),
      device_id: await deviceId(),
    });
    await finish('Ricorrenza eliminata ✓');
  });
  content.append(deleteBtn, Object.assign(el('p', 'muted small'), {
    textContent: 'I movimenti già registrati non verranno eliminati.',
  }));

  const sheet = openSheet('Ricorrenza', content);
}

// --- expiry notice ---------------------------------------------------------------

// The entry form is the front door: the notice states the whole count but
// only details the first few, so it never buries the amount field.
const MAX_NOTICE_ITEMS = 2;

// Amber notice listing the recurrences that are about to stop, with the two
// answers the family needs: review (extend or close) and postpone.
// Returns null when there is nothing to report — the common case.
export async function buildRenewalBanner(onChanged) {
  // The notice exists to ask for a decision; on a read-only device there is
  // no decision to take, so it would only be noise.
  if (!await canEdit()) return null;
  const expiring = await expiringRecurrences();
  if (!expiring.length) return null;

  const users = await getLive('users');
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const banner = el('div', 'banner');
  banner.append(el('div', 'banner-title', expiring.length === 1
    ? 'Una ripetizione sta per terminare'
    : `${expiring.length} ripetizioni stanno per terminare`));

  for (const rec of expiring.slice(0, MAX_NOTICE_ITEMS)) {
    const last = lastOccurrence(rec);
    const item = el('div', 'banner-item');
    item.append(el('div', '', [
      recurrenceTitle(rec, userName),
      FREQUENCY_LABELS[rec.frequency],
      formatMoney(rec.template?.amount_cents),
      last ? `ultima occorrenza il ${formatDate(last)}` : 'nessuna occorrenza rimasta',
    ].join(' · ')));

    const actions = el('div', 'banner-actions');
    const review = el('button', 'btn banner-btn', 'Rivedi');
    review.type = 'button';
    review.addEventListener('click', () =>
      openRecurrenceSheet(rec, userName, onChanged));
    const later = el('button', 'btn banner-btn', 'Più tardi');
    later.type = 'button';
    later.addEventListener('click', async () => {
      await snoozeRenewal(rec.id);
      onChanged();
    });
    actions.append(review, later);
    item.append(actions);
    banner.append(item);
  }

  const rest = expiring.length - MAX_NOTICE_ITEMS;
  if (rest > 0) {
    const more = el('div', 'banner-item');
    more.innerHTML = `Altre ${rest} in `
      + '<a href="#/settings">Impostazioni → Ricorrenze</a>.';
    banner.append(more);
  }
  return banner;
}
