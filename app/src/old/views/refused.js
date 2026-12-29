// Entries the server refused, and what to do about each.
//
// A refused entry is the one case where the devices of a household disagree
// and nothing will sort it out by itself: it exists on this device only, and it
// is not sent again. So it is listed, with the reason, until somebody corrects
// it, sends it again or gives it up.

import {
  getLive, putLocal, canEdit, conflictRows, discardConflict,
} from '../../core/db.js';
import { syncNow } from '../../core/sync.js';
import { el, openSheet, guardedSave } from '../components.js';
import { formatMoney, formatDate, toast } from '../../core/util.js';
import { t } from '../../core/i18n.js';
import { buildRecordForm } from './add.js';
import { recurrenceTitle, openRecurrenceSheet } from './recurrences.js';

// The server names the field that was wrong (`invalid amount_cents`), in
// English, for whoever reads its log. The ones a person can act on have a
// sentence of their own; anything else is shown as it came.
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

// Table -> the form that edits it (views/add.js), for the ones that have one.
// The rest are lines in Settings, where sending again or giving up is enough.
const FORM_FOR = {
  transactions: 'movimento',
  invoices: 'fattura',
  contracts: 'contratto',
  investment_transactions: 'investimento',
};

const joined = (...parts) => parts.filter(Boolean).join(' · ');

// One line saying which entry this is.
function describe(table, row, { userName, assetName }) {
  switch (table) {
    case 'transactions':
      return joined(row.subject || row.subcategory, formatMoney(row.amount_cents),
        formatDate(row.date));
    case 'invoices':
      return joined(t('movements.invoiceTitle',
        { number: row.number, year: row.year }), row.subject,
      formatMoney(row.amount_cents));
    case 'contracts':
      return joined(row.contractor || t('recordType.contract'),
        formatMoney(row.amount_cents), formatDate(row.payment_date));
    case 'investment_transactions':
      return joined(assetName.get(row.asset_id) || t('recordType.investment'),
        formatMoney(row.amount_cents), formatDate(row.date));
    case 'valuations':
      return joined(t('valuation.title',
        { name: assetName.get(row.asset_id) || '?' }), formatDate(row.date));
    case 'recurrences':
      return joined(t('recurrence.sheetTitle'), recurrenceTitle(row, userName));
    default: // users, categories, assets
      return row.name;
  }
}

// onChanged runs after every entry settled, for the screen underneath.
export async function openRefusedSheet(onChanged) {
  const [users, assets, editable] = await Promise.all([
    getLive('users'), getLive('assets'), canEdit(),
  ]);
  const names = {
    userName: new Map(users.map((u) => [u.id, u.name])),
    assetName: new Map(assets.map((a) => [a.id, a.name])),
  };
  const content = el('div');
  const sheet = openSheet(t('refused.title'), content);

  const settled = async () => {
    await syncNow();
    onChanged();
    await draw();
  };

  const draw = async () => {
    const entries = await conflictRows();
    if (!entries.length) {
      sheet.close();
      toast(t('refused.none'));
      return;
    }
    content.replaceChildren(el('p', 'muted small', t('refused.intro')),
      ...entries.map(buildEntry));
  };

  const buildEntry = ({ table, row }) => {
    const card = el('div', 'row-card row-static');
    const main = el('div', 'row-main');
    const title = describe(table, row, names);
    main.append(
      el('div', 'refused-title', row.deleted
        ? t('refused.deletionOf', { name: title }) : title),
      el('div', 'refused-reason', refusalText(row._conflict)),
    );
    const actions = el('div', 'banner-actions');
    const button = (label, className, run) => {
      const b = el('button', `btn ${className} btn-small`, label);
      b.type = 'button';
      guardedSave(b, run);
      actions.append(b);
    };
    if (editable && !row.deleted && (FORM_FOR[table] || table === 'recurrences')) {
      button(t('refused.correct'), 'btn-primary', () => correct(table, row));
    }
    if (editable) {
      button(t('refused.retry'), 'btn-secondary', async () => {
        await putLocal(table, row);
        await settled();
      });
    }
    button(t('refused.discard'), 'btn-danger', () => confirmDiscard(table, row, title));
    main.append(actions);
    card.append(main);
    return card;
  };

  const correct = async (table, row) => {
    if (table === 'recurrences') {
      openRecurrenceSheet(row, names.userName, settled);
      return;
    }
    const host = el('div');
    const editor = openSheet(t('movements.editTitle'), host);
    host.append(await buildRecordForm(FORM_FOR[table], row, () => {
      editor.close();
      settled();
    }));
  };

  // Asked first, unlike deleting an entry: there is no undo here, because what
  // is given up was never anywhere else.
  const confirmDiscard = (table, row, title) => {
    const body = el('div');
    const actions = el('div', 'form-actions');
    const dialog = openSheet(t('refused.discardTitle'), body);
    const cancel = el('button', 'btn btn-secondary', t('common.cancel'));
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const confirm = el('button', 'btn btn-danger', t('refused.discard'));
    confirm.type = 'button';
    guardedSave(confirm, async () => {
      await discardConflict(table, row.id);
      dialog.close();
      await settled();
    });
    actions.append(cancel, confirm);
    body.append(el('p', '', t('refused.discardConfirm', { name: title })), actions);
  };

  await draw();
}
