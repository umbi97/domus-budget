// Why the server refused an entry, in words.
//
// It names the field that was wrong (`invalid amount_cents`), in English, for
// whoever reads its log. The ones a person can act on have a sentence of their
// own; anything else is shown as it came.

import { t } from './i18n.js';

export function refusalText(reason) {
  if (reason === 'invoice_number_conflict') return t('movements.conflictBanner');
  if (reason === 'unknown table') return t('refused.reason.oldServer');
  if (/amount|share|price|fees|quantity/.test(reason)) {
    return t('refused.reason.amount');
  }
  if (/date/.test(reason)) return t('refused.reason.date');
  if (/too long/.test(reason)) return t('refused.reason.tooLong');
  return t('refused.reason.other', { reason });
}
