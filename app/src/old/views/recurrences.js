// Recurrences: the edit sheet (shared by Settings and the expiry notice)
// and the notice itself.
//
// The sheet lives here rather than in settings.js so the notice can open
// the very same editor without a circular import between the two views.

import { getLive, putLocal, deviceId, canEdit } from '../../core/db.js';
import { requestSync } from '../../core/sync.js';
import { el, field, openSheet, dateField, amountField } from '../components.js';
import {
  nowIso, todayIso, formatMoney, formatDate, addMonths, toast,
} from '../../core/util.js';
import { formatAmountInput } from '../../core/formula.js';
import {
  frequencyLabel, nextOccurrence, lastOccurrence, needsRenewalReview,
  materializeDue,
} from '../../core/recurring.js';
import {
  expiringRecurrences, snoozeRenewal, RENEWAL_ADVANCE_DAYS,
} from '../../core/renewals.js';
import { t } from '../../core/i18n.js';

export { frequencyLabel };

export function recordTypeLabel(type) {
  return t(`recordType.${type}`);
}

export function recurrenceTitle(rec, userName) {
  const tpl = rec.template || {};
  if (rec.record_type === 'transaction') {
    return tpl.subject || tpl.description
      || `${tpl.category} · ${tpl.subcategory}`;
  }
  if (rec.record_type === 'invoice') {
    return tpl.subject
      ? t('recurrence.invoiceTitled', { subject: tpl.subject })
      : t('recurrence.invoiceOf', { name: userName.get(tpl.user_id) || '?' });
  }
  return tpl.contractor || t('recordType.contract');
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
      ? t('recurrence.expiringWithDate', { date: formatDate(last) })
      : t('recurrence.expiringNoDate');
    content.append(notice);
  }
  content.append(Object.assign(el('p', 'muted small'), {
    textContent: t('recurrence.summary', {
      type: recordTypeLabel(rec.record_type),
      frequency: frequencyLabel(rec.frequency),
      date: formatDate(rec.start_date),
    }),
  }));

  const amount = amountField(formatAmountInput(rec.template?.amount_cents));
  const fAmount = field(t('recurrence.amountLabel'), amount);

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
      fEnd.clearError();
    });
    return b;
  };
  quickRow.append(
    mkExtend(t('recurrence.extendMonths', { count: 6 }), 6),
    mkExtend(t('recurrence.extendYear'), 12),
    mkExtend(t('recurrence.noEnd'), null),
  );
  const endWrap = el('div');
  endWrap.append(endDate, quickRow);
  endWrap.input = endDate.input; // keeps the <label for> binding in field()
  const fEnd = field(t('recurrence.endLabel'), endWrap,
    t('recurrence.endHint'));
  content.append(fAmount, fEnd);

  const finish = async (message) => {
    requestSync();
    await materializeDue();
    toast(message);
    sheet.close();
    onChanged();
  };

  const saveBtn = el('button', 'btn btn-primary', t('common.save'));
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', async () => {
    const cents = amount.getCents();
    if (cents === null || cents <= 0) {
      fAmount.setError(t('recurrence.amountPositive'));
      return;
    }
    const end = endDate.input.value || null;
    if (end && end < rec.start_date) {
      fEnd.setError(t('recurrence.endAfterStart'));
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
    await finish(t('recurrence.updated'));
  });
  content.append(saveBtn);

  const toggleBtn = el('button', 'btn btn-secondary', rec.active
    ? (atEnd ? t('recurrence.close') : t('recurrence.suspend'))
    : t('recurrence.resume'));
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
      ? (atEnd ? t('recurrence.closed') : t('recurrence.suspended'))
      : t('recurrence.resumed'));
  });
  content.append(toggleBtn);

  const deleteBtn = el('button', 'btn btn-danger', t('recurrence.delete'));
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
    await finish(t('recurrence.deleted'));
  });
  content.append(deleteBtn, Object.assign(el('p', 'muted small'), {
    textContent: t('recurrence.deleteNote'),
  }));

  const sheet = openSheet(t('recurrence.sheetTitle'), content);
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
  banner.append(el('div', 'banner-title',
    t('recurrence.notice.title', { count: expiring.length })));

  for (const rec of expiring.slice(0, MAX_NOTICE_ITEMS)) {
    const last = lastOccurrence(rec);
    const item = el('div', 'banner-item');
    item.append(el('div', '', [
      recurrenceTitle(rec, userName),
      frequencyLabel(rec.frequency),
      formatMoney(rec.template?.amount_cents),
      last
        ? t('recurrence.notice.lastOn', { date: formatDate(last) })
        : t('recurrence.notice.noneLeft'),
    ].join(' · ')));

    const actions = el('div', 'banner-actions');
    const review = el('button', 'btn banner-btn', t('recurrence.notice.review'));
    review.type = 'button';
    review.addEventListener('click', () =>
      openRecurrenceSheet(rec, userName, onChanged));
    const later = el('button', 'btn banner-btn', t('recurrence.notice.later'));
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
    // Composed, not innerHTML: catalogue entries are plain text everywhere,
    // so a translation can never smuggle markup in. The whole sentence is
    // the link rather than a word inside it — one less thing to translate
    // around.
    const more = el('div', 'banner-item');
    const link = el('a', '', t('recurrence.notice.more', { count: rest }));
    link.href = '#/settings';
    more.append(link);
    banner.append(more);
  }
  return banner;
}
