// Impostazioni: family members, categories, recurrences, sync status,
// local data export.

import {
  getLive, getAll, putLocal, getMeta, deviceId, canEdit, activeBudget, TABLES,
} from '../db.js';
import { requestSync, syncNow } from '../sync.js';
import { el, field, openSheet } from '../components.js';
import { openBudgetSwitcher, openAttachCodeSheet } from './budgets.js';
import { uuid, nowIso, todayIso, formatMoney, formatDate, toast } from '../util.js';
import { getCategoryRows } from '../taxonomy.js';
import { FREQUENCY_LABELS, nextOccurrence } from '../recurring.js';
import {
  RECORD_TYPE_LABELS, recurrenceTitle, openRecurrenceSheet, isExpiring,
} from './recurrences.js';

export async function renderSettings(container) {
  const users = await getLive('users');
  const editable = await canEdit();
  const rerender = () => renderSettings(clear(container));

  container.append(await buildBudgetCard(editable));

  // --- family members
  const usersCard = el('div', 'card');
  usersCard.append(el('h2', 'card-title', 'Membri della famiglia'));

  if (!editable) {
    usersCard.append(buildMembersList(users));
    container.append(
      usersCard,
      await buildCategoriesCard(rerender, editable),
      await buildRecurrencesCard(rerender, users, editable),
      await buildSyncCard(rerender),
      buildBackupCard(),
    );
    return;
  }

  if (!users.length) {
    usersCard.append(Object.assign(el('p', 'muted small'), {
      textContent:
        'Aggiungi i membri che partecipano al bilancio. Serve almeno un membro ' +
        'per registrare i movimenti.',
    }));
  }

  for (const user of users) {
    const row = el('div', 'member-row');
    const input = el('input', 'input');
    input.value = user.name;
    input.setAttribute('aria-label', `Nome del membro ${user.name}`);
    const save = el('button', 'btn btn-secondary', 'Rinomina');
    save.type = 'button';
    save.setAttribute('aria-label', `Rinomina ${user.name}`);
    save.addEventListener('click', async () => {
      const name = input.value.trim();
      if (!name || name === user.name) return;
      await putLocal('users', { ...user, name, updated_at: nowIso() });
      requestSync();
      toast('Nome aggiornato ✓');
    });
    row.append(input, save);
    usersCard.append(row);
  }

  const addRow = el('div', 'member-row');
  addRow.style.marginTop = '10px';
  const newName = el('input', 'input');
  newName.placeholder = 'Nome del nuovo membro';
  newName.setAttribute('aria-label', 'Nome del nuovo membro');
  const addBtn = el('button', 'btn btn-primary', 'Aggiungi');
  addBtn.type = 'button';
  const addUser = async () => {
    const name = newName.value.trim();
    if (!name) return;
    await putLocal('users', {
      id: uuid(),
      name,
      device_id: await deviceId(),
      created_at: nowIso(),
      updated_at: nowIso(),
      deleted: 0,
    });
    requestSync();
    toast(`${name} aggiunto ✓`);
    rerender();
  };
  addBtn.addEventListener('click', addUser);
  newName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addUser();
  });
  addRow.append(newName, addBtn);
  usersCard.append(addRow);

  container.append(
    usersCard,
    await buildCategoriesCard(rerender, editable),
    await buildRecurrencesCard(rerender, users, editable),
    await buildSyncCard(rerender),
    buildBackupCard(),
  );
}

// --- accesso --------------------------------------------------------------

function buildMembersList(users) {
  const wrap = el('div');
  if (!users.length) {
    return Object.assign(el('p', 'muted small'),
      { textContent: 'Nessun membro registrato in questo bilancio.' });
  }
  for (const user of users) {
    const row = el('div', 'row-card row-static');
    row.append(el('div', 'row-main', user.name));
    wrap.append(row);
  }
  return wrap;
}

async function buildBudgetCard(editable) {
  const budget = await activeBudget();
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Bilancio'));
  const name = el('p');
  name.style.fontWeight = '700';
  // From a remote server: text, never markup.
  name.textContent = budget.name || 'Bilancio';
  const info = el('p', 'muted small');
  info.textContent = editable
    ? `${new URL(budget.base_url).host} · permesso di modifica.`
    : `${new URL(budget.base_url).host} · sola lettura: puoi consultare tutto, `
      + 'ma non registrare né modificare. I codici di accesso si generano sul '
      + 'PC che ospita il bilancio.';
  card.append(name, info);

  // Without a code nothing leaves this device. Say so where it is noticed,
  // and put the way out right next to it.
  if (!budget.token || budget.revoked) {
    const notice = el('div', 'banner');
    notice.textContent = budget.revoked
      ? 'L\'accesso di questo dispositivo è stato revocato: i dati non vengono '
        + 'più sincronizzati.'
      : 'Questo bilancio non ha ancora un codice di accesso: i dati restano su '
        + 'questo dispositivo e non vengono sincronizzati.';
    const attach = el('button', 'btn btn-primary', 'Inserisci codice');
    attach.type = 'button';
    attach.addEventListener('click', () => openAttachCodeSheet());
    card.append(notice, attach);
    return card;
  }

  const switchBtn = el('button', 'btn btn-secondary', 'Cambia bilancio');
  switchBtn.type = 'button';
  switchBtn.addEventListener('click', openBudgetSwitcher);
  card.append(switchBtn);
  return card;
}

// --- sincronizzazione e backup --------------------------------------------

async function buildSyncCard(rerender) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Sincronizzazione'));
  const lastSeq = await getMeta('last_seq', 0);
  const device = await deviceId();
  const info = el('p', 'muted small');
  info.textContent =
    `Dispositivo: ${device.slice(0, 8)} · Ultima sequenza ricevuta: ${lastSeq}. ` +
    'I dati vengono sincronizzati automaticamente quando il server del bilancio è raggiungibile.';
  const syncBtn = el('button', 'btn btn-secondary', 'Sincronizza ora');
  syncBtn.type = 'button';
  syncBtn.addEventListener('click', async () => {
    await syncNow();
    rerender();
  });
  card.append(info, syncBtn);
  return card;
}

function buildBackupCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Backup'));
  card.append(Object.assign(el('p', 'muted small'), {
    textContent:
      'Scarica una copia dei dati del bilancio attivo in formato JSON. ' +
      'Il database principale è il file SQLite sul PC che ospita il bilancio: ' +
      'fanne una copia periodica.',
  }));
  const exportBtn = el('button', 'btn btn-secondary', 'Esporta dati (JSON)');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', async () => {
    const budget = await activeBudget();
    const dump = { exported_at: nowIso(), budget: budget.name };
    for (const table of TABLES) {
      // budget_id is this device's own partition key: meaningless elsewhere.
      dump[table] = (await getAll(table)).map(({ budget_id, ...row }) => row);
    }
    const blob = new Blob([JSON.stringify(dump, null, 2)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bilancio-backup-${nowIso().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  card.append(exportBtn);
  return card;
}

// --- categorie ----------------------------------------------------------------

// Rewrites every live transaction matched by `test` — and the templates of
// transaction recurrences, so future occurrences follow — after a category
// or subcategory rename. Returns the number of movements touched.
async function renameInRecords(test, patch) {
  const dev = await deviceId();
  let count = 0;
  for (const t of await getLive('transactions')) {
    if (!test(t)) continue;
    await putLocal('transactions',
      { ...t, ...patch, updated_at: nowIso(), device_id: dev });
    count += 1;
  }
  for (const r of await getLive('recurrences')) {
    if (r.record_type !== 'transaction') continue;
    const tpl = r.template || {};
    if (!test(tpl)) continue;
    await putLocal('recurrences', {
      ...r,
      template: { ...tpl, ...patch },
      updated_at: nowIso(),
      device_id: dev,
    });
  }
  return count;
}

async function buildCategoriesCard(rerender, editable) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Categorie'));

  const rows = await getCategoryRows();
  const synced = rows.length > 0 && rows[0].id !== null;
  if (!editable) {
    for (const row of rows) {
      const line = el('div', 'row-card row-static');
      const icon = el('div', 'row-icon');
      icon.textContent = row.icon || '📁';
      const main = el('div', 'row-main');
      const subs = row.subcategories.length;
      main.append(
        el('div', 'row-title', row.name),
        el('div', 'row-sub', `${subs} sottocategori${subs === 1 ? 'a' : 'e'}`),
      );
      line.append(icon, main);
      card.append(line);
    }
    return card;
  }
  if (!synced) {
    card.append(Object.assign(el('p', 'muted small'), {
      textContent:
        'Le categorie diventano modificabili dopo la prima sincronizzazione ' +
        'con il server di casa.',
    }));
    return card;
  }

  card.append(Object.assign(el('p', 'muted small'), {
    textContent:
      'Le modifiche valgono per tutta la famiglia. Rinominare una categoria ' +
      'aggiorna anche i movimenti già registrati.',
  }));

  const transactions = await getLive('transactions');
  const usageCount = (name, sub = null) => transactions.filter(
    (t) => t.category === name && (sub === null || t.subcategory === sub),
  ).length;

  rows.forEach((row, index) => {
    const line = el('div', 'row-card');
    const icon = el('div', 'row-icon');
    icon.textContent = row.icon || '📁';
    const main = el('div', 'row-main');
    const subs = row.subcategories.length;
    main.append(
      el('div', 'row-title', row.name),
      el('div', 'row-sub',
        `${subs} sottocategori${subs === 1 ? 'a' : 'e'}`),
    );
    const controls = el('div');
    controls.style.display = 'flex';
    controls.style.gap = '4px';
    const mkMove = (label, target, ariaLabel) => {
      const b = el('button', 'btn btn-secondary', label);
      b.type = 'button';
      b.setAttribute('aria-label', ariaLabel);
      b.disabled = !target;
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!target) return;
        const dev = await deviceId();
        // swapping sort_order swaps the two palette slots as well: the one
        // legitimate renumbering
        await putLocal('categories', {
          ...row, sort_order: target.sort_order,
          updated_at: nowIso(), device_id: dev,
        });
        await putLocal('categories', {
          ...target, sort_order: row.sort_order,
          updated_at: nowIso(), device_id: dev,
        });
        requestSync();
        rerender();
      });
      return b;
    };
    controls.append(
      mkMove('▲', rows[index - 1], `Sposta ${row.name} più in alto`),
      mkMove('▼', rows[index + 1], `Sposta ${row.name} più in basso`),
    );
    line.append(icon, main, controls);
    line.setAttribute('role', 'button');
    line.tabIndex = 0;
    const open = () => openCategorySheet(row, rows, usageCount, rerender);
    line.addEventListener('click', open);
    line.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
    card.append(line);
  });

  const addRow = el('div', 'member-row');
  addRow.style.marginTop = '10px';
  const newName = el('input', 'input');
  newName.placeholder = 'Nuova categoria';
  newName.setAttribute('aria-label', 'Nome della nuova categoria');
  const addBtn = el('button', 'btn btn-primary', 'Aggiungi');
  addBtn.type = 'button';
  const addCategory = async () => {
    const name = newName.value.trim();
    if (!name) return;
    if (rows.some((r) => r.name === name)) {
      toast('Esiste già una categoria con questo nome', 'err');
      return;
    }
    await putLocal('categories', {
      id: uuid(),
      name,
      icon: '',
      sort_order: Math.max(-1, ...rows.map((r) => r.sort_order)) + 1,
      subcategories: [],
      device_id: await deviceId(),
      created_at: nowIso(),
      updated_at: nowIso(),
      deleted: 0,
    });
    requestSync();
    toast(`${name} aggiunta ✓`);
    rerender();
  };
  addBtn.addEventListener('click', addCategory);
  newName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addCategory();
  });
  addRow.append(newName, addBtn);
  card.append(addRow);
  return card;
}

function openCategorySheet(row, allRows, usageCount, rerender) {
  const content = el('div');

  const nameInput = el('input', 'input');
  nameInput.value = row.name;
  const iconInput = el('input', 'input');
  iconInput.value = row.icon || '';
  const fName = field('Nome', nameInput);
  const fIcon = field('Icona', iconInput, 'Un’emoji, es. 🏠');
  content.append(fName, fIcon);

  const saveBtn = el('button', 'btn btn-primary', 'Salva');
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', async () => {
    const newName = nameInput.value.trim();
    if (!newName) {
      fName.setError('Il nome non può essere vuoto.');
      return;
    }
    if (newName !== row.name
        && allRows.some((r) => r !== row && r.name === newName)) {
      fName.setError('Esiste già una categoria con questo nome.');
      return;
    }
    saveBtn.disabled = true;
    let touched = 0;
    if (newName !== row.name) {
      touched = await renameInRecords(
        (t) => t.category === row.name, { category: newName },
      );
    }
    await putLocal('categories', {
      ...row,
      name: newName,
      icon: iconInput.value.trim(),
      updated_at: nowIso(),
      device_id: await deviceId(),
    });
    requestSync();
    toast(touched
      ? `Categoria salvata · ${touched} movimenti aggiornati ✓`
      : 'Categoria salvata ✓');
    sheet.close();
    rerender();
  });
  content.append(saveBtn);

  // --- subcategories
  content.append(el('h3', 'card-title', 'Sottocategorie'));
  const subHost = el('div');
  content.append(subHost);

  const drawSubs = () => {
    subHost.innerHTML = '';
    for (const sub of row.subcategories) {
      const line = el('div', 'member-row');
      const input = el('input', 'input');
      input.value = sub;
      input.setAttribute('aria-label', `Sottocategoria ${sub}`);
      const renameBtn = el('button', 'btn btn-secondary', 'Rinomina');
      renameBtn.type = 'button';
      renameBtn.addEventListener('click', async () => {
        const next = input.value.trim();
        if (!next || next === sub) return;
        if (row.subcategories.includes(next)) {
          toast('Sottocategoria già presente', 'err');
          return;
        }
        const touched = await renameInRecords(
          (t) => t.category === row.name && t.subcategory === sub,
          { subcategory: next },
        );
        row.subcategories = row.subcategories.map((s) => (s === sub ? next : s));
        await saveRow();
        toast(touched
          ? `Sottocategoria salvata · ${touched} movimenti aggiornati ✓`
          : 'Sottocategoria salvata ✓');
        drawSubs();
      });
      const delBtn = el('button', 'btn btn-danger', 'Elimina');
      delBtn.type = 'button';
      const used = usageCount(row.name, sub);
      if (used) {
        delBtn.disabled = true;
        delBtn.title = `In uso in ${used} moviment${used === 1 ? 'o' : 'i'}`;
      }
      delBtn.addEventListener('click', async () => {
        row.subcategories = row.subcategories.filter((s) => s !== sub);
        await saveRow();
        toast('Sottocategoria eliminata ✓');
        drawSubs();
      });
      line.append(input, renameBtn, delBtn);
      subHost.append(line);
    }

    const addLine = el('div', 'member-row');
    addLine.style.marginTop = '10px';
    const newSub = el('input', 'input');
    newSub.placeholder = 'Nuova sottocategoria';
    newSub.setAttribute('aria-label', 'Nome della nuova sottocategoria');
    const addBtn = el('button', 'btn btn-primary', 'Aggiungi');
    addBtn.type = 'button';
    const addSub = async () => {
      const name = newSub.value.trim();
      if (!name) return;
      if (row.subcategories.includes(name)) {
        toast('Sottocategoria già presente', 'err');
        return;
      }
      row.subcategories = [...row.subcategories, name];
      await saveRow();
      toast(`${name} aggiunta ✓`);
      drawSubs();
    };
    addBtn.addEventListener('click', addSub);
    newSub.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addSub();
    });
    addLine.append(newSub, addBtn);
    subHost.append(addLine);
  };

  const saveRow = async () => {
    await putLocal('categories', {
      ...row,
      updated_at: nowIso(),
      device_id: await deviceId(),
    });
    requestSync();
  };

  drawSubs();

  // --- delete category
  const deleteBtn = el('button', 'btn btn-danger', 'Elimina categoria');
  deleteBtn.type = 'button';
  deleteBtn.style.marginTop = '16px';
  const usedTotal = usageCount(row.name);
  if (usedTotal) {
    deleteBtn.disabled = true;
    content.append(deleteBtn, Object.assign(el('p', 'muted small'), {
      textContent: `In uso in ${usedTotal} moviment${usedTotal === 1 ? 'o' : 'i'}: `
        + 'per eliminarla, sposta prima quei movimenti in un’altra categoria.',
    }));
  } else {
    deleteBtn.addEventListener('click', async () => {
      await putLocal('categories', {
        ...row,
        deleted: 1,
        updated_at: nowIso(),
        device_id: await deviceId(),
      });
      requestSync();
      toast('Categoria eliminata ✓');
      sheet.close();
      rerender();
    });
    content.append(deleteBtn);
  }

  const sheet = openSheet(row.name, content, { onClose: rerender });
}

// --- ricorrenze ---------------------------------------------------------------
// The edit sheet and the shared labels live in ./recurrences.js: the expiry
// notice on the Inserisci view opens the very same sheet.

async function buildRecurrencesCard(rerender, users, editable) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', 'Ricorrenze'));

  const recs = await getLive('recurrences');
  if (!recs.length) {
    card.append(Object.assign(el('p', 'muted small'), {
      textContent:
        'Nessuna ricorrenza attiva. Durante l’inserimento, imposta «Ripeti» ' +
        'per registrare automaticamente affitto, abbonamenti e altre spese fisse.',
    }));
    return card;
  }

  const userName = new Map(users.map((u) => [u.id, u.name]));
  const today = todayIso();
  recs.sort((a, b) => (b.active - a.active)
    || a.start_date.localeCompare(b.start_date));

  for (const rec of recs) {
    const line = el('div', 'row-card');
    const icon = el('div', 'row-icon');
    icon.textContent = '🔁';
    const main = el('div', 'row-main');
    const next = rec.active ? nextOccurrence(rec, today) : null;
    const status = !rec.active
      ? 'sospesa'
      : next
        ? `prossima: ${formatDate(next)}`
        : 'terminata';
    main.append(
      el('div', 'row-title', recurrenceTitle(rec, userName)),
      el('div', 'row-sub',
        `${RECORD_TYPE_LABELS[rec.record_type]} · ${FREQUENCY_LABELS[rec.frequency]}`
        + ` · ${formatMoney(rec.template?.amount_cents)} · ${status}`),
    );
    line.append(icon, main);
    // Same amber vocabulary as the notice on the Inserisci view.
    const expiring = isExpiring(rec, today);
    if (expiring) line.append(el('div', 'row-badge expiring', 'In scadenza'));
    // Spent and suspended recurrences recede — unless they are the ones
    // waiting for a decision.
    if ((!rec.active || !next) && !expiring) line.style.opacity = '.6';
    if (!editable) {
      line.classList.add('row-static');
      card.append(line);
      continue;
    }
    line.setAttribute('role', 'button');
    line.tabIndex = 0;
    const open = () => openRecurrenceSheet(rec, userName, rerender);
    line.addEventListener('click', open);
    line.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
    card.append(line);
  }
  return card;
}

function clear(container) {
  container.innerHTML = '';
  return container;
}
