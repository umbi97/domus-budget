// Settings: budget, family members, categories, repetitions, language and
// currency, sync status, local data export, the way into the guide, and what
// the app is.

import {
  getLive, getAll, putLocal, getMeta, deviceId, canEdit, activeBudget, TABLES,
  unsettledCounts,
} from '../../core/db.js';
import { requestSync, syncNow } from '../../core/sync.js';
import { el, field, openSheet, segmented } from '../components.js';
import { openBudgetSwitcher, openAttachCodeSheet } from './budgets.js';
import { openRefusedSheet } from './refused.js';
import { uuid, nowIso, todayIso, formatMoney, formatDate, toast } from '../../core/util.js';
import {
  t, LANGUAGES, CURRENCIES, getLanguage, getCurrency, setLanguage, setCurrency,
} from '../../core/i18n.js';
import { APP_VERSION, REPO_URL, SUPPORT_URL } from '../../core/config.js';
import { getCategoryRows } from '../../core/taxonomy.js';
import { nextOccurrence } from '../../core/recurring.js';
import {
  frequencyLabel, recordTypeLabel, recurrenceTitle, openRecurrenceSheet,
  isExpiring,
} from './recurrences.js';

export async function renderSettings(container, rerender) {
  const users = await getLive('users');
  const editable = await canEdit();

  container.append(await buildBudgetCard(editable));

  // --- family members
  const usersCard = el('div', 'card');
  usersCard.append(el('h2', 'card-title', t('settings.members.title')));

  if (!editable) {
    usersCard.append(buildMembersList(users));
    container.append(
      usersCard,
      await buildCategoriesCard(rerender, editable),
      await buildRecurrencesCard(rerender, users, editable),
      buildPreferencesCard(),
      buildHelpCard(),
      await buildSyncCard(rerender),
      buildBackupCard(),
      buildAboutCard(),
    );
    return;
  }

  if (!users.length) {
    usersCard.append(Object.assign(el('p', 'muted small'), {
      textContent: t('settings.members.empty'),
    }));
  }

  for (const user of users) {
    const row = el('div', 'member-row');
    const input = el('input', 'input');
    // The default as well as the value: that is how a redraw tells a name being
    // corrected from one nobody has touched (watchTyping in js/draw.js).
    input.defaultValue = user.name;
    input.setAttribute('aria-label',
      t('settings.members.nameAria', { name: user.name }));
    const save = el('button', 'btn btn-secondary', t('common.rename'));
    save.type = 'button';
    save.setAttribute('aria-label',
      t('settings.members.renameAria', { name: user.name }));
    save.addEventListener('click', async () => {
      const name = input.value.trim();
      if (!name || name === user.name) return;
      await putLocal('users', { ...user, name, updated_at: nowIso() });
      requestSync();
      toast(t('settings.members.renamed'));
      rerender();
    });
    row.append(input, save);
    usersCard.append(row);
  }

  const addRow = el('div', 'member-row');
  addRow.style.marginTop = '10px';
  const newName = el('input', 'input');
  newName.placeholder = t('settings.members.newPlaceholder');
  newName.setAttribute('aria-label', t('settings.members.newPlaceholder'));
  const addBtn = el('button', 'btn btn-primary', t('common.add'));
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
    toast(t('settings.members.added', { name }));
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
    buildPreferencesCard(),
    buildHelpCard(),
    await buildSyncCard(rerender),
    buildBackupCard(),
    buildAboutCard(),
  );
}

// --- access ---------------------------------------------------------------

function buildMembersList(users) {
  const wrap = el('div');
  if (!users.length) {
    return Object.assign(el('p', 'muted small'),
      { textContent: t('settings.members.none') });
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
  card.append(el('h2', 'card-title', t('settings.budget.title')));
  const name = el('p');
  name.style.fontWeight = '700';
  // From a remote server: text, never markup.
  name.textContent = budget.name || t('app.defaultBudgetName');
  const info = el('p', 'muted small');
  const host = new URL(budget.base_url).host;
  info.textContent = editable
    ? t('settings.budget.editor', { host })
    : t('settings.budget.viewer', { host });
  card.append(name, info);

  // Without a code nothing leaves this device. Say so where it is noticed,
  // and put the way out right next to it.
  if (!budget.token || budget.revoked) {
    const notice = el('div', 'banner');
    notice.textContent = budget.revoked
      ? t('settings.budget.revoked')
      : t('settings.budget.noCode');
    const attach = el('button', 'btn btn-primary',
      t('settings.budget.enterCode'));
    attach.type = 'button';
    attach.addEventListener('click', () => openAttachCodeSheet());
    card.append(notice, attach);
    return card;
  }

  const switchBtn = el('button', 'btn btn-secondary',
    t('settings.budget.switch'));
  switchBtn.type = 'button';
  switchBtn.addEventListener('click', openBudgetSwitcher);
  card.append(switchBtn);
  return card;
}

// --- language and currency -------------------------------------------------
// A device preference, not budget data — so it is offered to read-only
// viewers too, and it is written to localStorage rather than through
// putLocal, which would refuse the write. Both setters reload; see i18n.js.

function buildPreferencesCard() {
  const card = el('div', 'card');
  card.append(
    el('h2', 'card-title', t('settings.appearance.title')),
    Object.assign(el('p', 'muted small'), {
      textContent: t('settings.appearance.hint'),
    }),
  );

  card.append(field(
    t('settings.language.label'),
    segmented(
      LANGUAGES.map((entry) => ({ value: entry.code, label: entry.label })),
      getLanguage(),
      (code) => setLanguage(code),
    ),
  ));

  const select = el('select', 'input');
  for (const code of CURRENCIES) {
    const option = document.createElement('option');
    option.value = code;
    // The code next to the symbol: "$" on its own does not say which dollar.
    option.textContent = `${code} · ${symbolFor(code)}`;
    if (code === getCurrency()) option.selected = true;
    select.append(option);
  }
  select.addEventListener('change', () => setCurrency(select.value));
  card.append(field(t('settings.currency.label'), select,
    t('settings.currency.hint')));

  return card;
}

function symbolFor(code) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency: code, maximumFractionDigits: 0,
  }).formatToParts(0).find((part) => part.type === 'currency')?.value || code;
}

function buildHelpCard() {
  const card = el('div', 'card');
  card.append(
    el('h2', 'card-title', t('settings.help.title')),
    Object.assign(el('p', 'muted small'), {
      textContent: t('settings.help.body'),
    }),
  );
  const open = el('a', 'btn btn-secondary', t('settings.help.open'));
  open.href = '#/help';
  card.append(open);
  return card;
}

// --- syncing and backup ---------------------------------------------------

async function buildSyncCard(rerender) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', t('settings.sync.title')));
  const lastSeq = await getMeta('last_seq', 0);
  const device = await deviceId();
  const info = el('p', 'muted small');
  info.textContent = t('settings.sync.info', {
    device: device.slice(0, 8), seq: lastSeq,
  });
  const syncBtn = el('button', 'btn btn-secondary', t('settings.sync.now'));
  syncBtn.type = 'button';
  syncBtn.addEventListener('click', async () => {
    await syncNow();
    rerender();
  });
  card.append(info);
  const { refused } = await unsettledCounts();
  if (refused) {
    const review = el('button', 'btn btn-secondary',
      t('refused.review', { count: refused }));
    review.type = 'button';
    review.style.marginBottom = '8px';
    review.addEventListener('click', () => openRefusedSheet(rerender));
    card.append(review);
  }
  card.append(syncBtn);
  return card;
}

function buildBackupCard() {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', t('settings.backup.title')));
  card.append(Object.assign(el('p', 'muted small'), {
    textContent: t('settings.backup.body'),
  }));
  const exportBtn = el('button', 'btn btn-secondary',
    t('settings.backup.export'));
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
    a.download = `${t('settings.backup.filename')}-${nowIso().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  card.append(exportBtn);
  return card;
}

// --- about -----------------------------------------------------------------
// The only place the app names anything outside itself. Both entries are plain
// links: the server's CSP allows no third-party script or image, and following
// one is a deliberate click, so a device that never taps them never speaks to
// anyone but its own budget server.

function externalLink(href, label) {
  const link = el('a', 'btn btn-secondary', label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function buildAboutCard() {
  const card = el('div', 'card');
  card.append(
    el('h2', 'card-title', t('settings.about.title')),
    Object.assign(el('p', 'muted small'), {
      textContent: t('settings.about.body'),
    }),
    el('p', 'muted small', t('settings.about.version', { version: APP_VERSION })),
    externalLink(REPO_URL, t('settings.about.repo')),
  );

  // Asking twice would be asking too much: one line, below everything else,
  // and gone entirely from a build that cleared SUPPORT_URL.
  if (SUPPORT_URL) {
    card.append(
      Object.assign(el('p', 'muted small'), {
        textContent: t('settings.about.supportHint'),
      }),
      externalLink(SUPPORT_URL, t('settings.about.support')),
    );
  }
  return card;
}

// --- categories ------------------------------------------------------------

// Rewrites every live transaction matched by `test` — and the templates of
// transaction recurrences, so future occurrences follow — after a category
// or subcategory rename. Returns the number of movements touched.
async function renameInRecords(test, patch) {
  const dev = await deviceId();
  let count = 0;
  for (const tx of await getLive('transactions')) {
    if (!test(tx)) continue;
    await putLocal('transactions',
      { ...tx, ...patch, updated_at: nowIso(), device_id: dev });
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
  card.append(el('h2', 'card-title', t('settings.categories.title')));

  const rows = await getCategoryRows();
  const synced = rows.length > 0 && rows[0].id !== null;
  if (!editable) {
    for (const row of rows) {
      const line = el('div', 'row-card row-static');
      const icon = el('div', 'row-icon');
      icon.textContent = row.icon || '📁';
      const main = el('div', 'row-main');
      main.append(
        el('div', 'row-title', row.name),
        el('div', 'row-sub', t('settings.categories.count',
          { count: row.subcategories.length })),
      );
      line.append(icon, main);
      card.append(line);
    }
    return card;
  }
  if (!synced) {
    card.append(Object.assign(el('p', 'muted small'), {
      textContent: t('settings.categories.notSynced'),
    }));
    return card;
  }

  card.append(Object.assign(el('p', 'muted small'), {
    textContent: t('settings.categories.hint'),
  }));

  const transactions = await getLive('transactions');
  const usageCount = (name, sub = null) => transactions.filter(
    (tx) => tx.category === name && (sub === null || tx.subcategory === sub),
  ).length;

  rows.forEach((row, index) => {
    const line = el('div', 'row-card');
    const icon = el('div', 'row-icon');
    icon.textContent = row.icon || '📁';
    const main = el('div', 'row-main');
    main.append(
      el('div', 'row-title', row.name),
      el('div', 'row-sub', t('settings.categories.count',
        { count: row.subcategories.length })),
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
      mkMove('▲', rows[index - 1],
        t('settings.categories.moveUp', { name: row.name })),
      mkMove('▼', rows[index + 1],
        t('settings.categories.moveDown', { name: row.name })),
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
  newName.placeholder = t('settings.categories.newPlaceholder');
  newName.setAttribute('aria-label', t('settings.categories.newAria'));
  const addBtn = el('button', 'btn btn-primary', t('common.add'));
  addBtn.type = 'button';
  const addCategory = async () => {
    const name = newName.value.trim();
    if (!name) return;
    if (rows.some((r) => r.name === name)) {
      toast(t('settings.categories.duplicate'), 'err');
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
    toast(t('settings.categories.added', { name }));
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
  const fName = field(t('common.name'), nameInput);
  const fIcon = field(t('settings.categories.iconLabel'), iconInput,
    t('settings.categories.iconHint'));
  content.append(fName, fIcon);

  const saveBtn = el('button', 'btn btn-primary', t('common.save'));
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', async () => {
    const newName = nameInput.value.trim();
    if (!newName) {
      fName.setError(t('settings.categories.nameEmpty'));
      return;
    }
    if (newName !== row.name
        && allRows.some((r) => r !== row && r.name === newName)) {
      fName.setError(t('settings.categories.duplicateInline'));
      return;
    }
    saveBtn.disabled = true;
    let touched = 0;
    if (newName !== row.name) {
      touched = await renameInRecords(
        (tx) => tx.category === row.name, { category: newName },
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
      ? t('settings.categories.savedUpdated', { count: touched })
      : t('settings.categories.saved'));
    sheet.close();
    rerender();
  });
  content.append(saveBtn);

  // --- subcategories
  content.append(el('h3', 'card-title', t('settings.subcategories.title')));
  const subHost = el('div');
  content.append(subHost);

  const drawSubs = () => {
    subHost.innerHTML = '';
    for (const sub of row.subcategories) {
      const line = el('div', 'member-row');
      const input = el('input', 'input');
      input.value = sub;
      input.setAttribute('aria-label',
        t('settings.subcategories.aria', { name: sub }));
      const renameBtn = el('button', 'btn btn-secondary', t('common.rename'));
      renameBtn.type = 'button';
      renameBtn.addEventListener('click', async () => {
        const next = input.value.trim();
        if (!next || next === sub) return;
        if (row.subcategories.includes(next)) {
          toast(t('settings.subcategories.duplicate'), 'err');
          return;
        }
        const touched = await renameInRecords(
          (tx) => tx.category === row.name && tx.subcategory === sub,
          { subcategory: next },
        );
        row.subcategories = row.subcategories.map((s) => (s === sub ? next : s));
        await saveRow();
        toast(touched
          ? t('settings.subcategories.savedUpdated', { count: touched })
          : t('settings.subcategories.saved'));
        drawSubs();
      });
      const delBtn = el('button', 'btn btn-danger', t('common.delete'));
      delBtn.type = 'button';
      const used = usageCount(row.name, sub);
      if (used) {
        delBtn.disabled = true;
        delBtn.title = t('settings.categories.inUse', { count: used });
      }
      delBtn.addEventListener('click', async () => {
        row.subcategories = row.subcategories.filter((s) => s !== sub);
        await saveRow();
        toast(t('settings.subcategories.deleted'));
        drawSubs();
      });
      line.append(input, renameBtn, delBtn);
      subHost.append(line);
    }

    const addLine = el('div', 'member-row');
    addLine.style.marginTop = '10px';
    const newSub = el('input', 'input');
    newSub.placeholder = t('settings.subcategories.newPlaceholder');
    newSub.setAttribute('aria-label', t('settings.subcategories.newAria'));
    const addBtn = el('button', 'btn btn-primary', t('common.add'));
    addBtn.type = 'button';
    const addSub = async () => {
      const name = newSub.value.trim();
      if (!name) return;
      if (row.subcategories.includes(name)) {
        toast(t('settings.subcategories.duplicate'), 'err');
        return;
      }
      row.subcategories = [...row.subcategories, name];
      await saveRow();
      toast(t('settings.subcategories.added', { name }));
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
  const deleteBtn = el('button', 'btn btn-danger',
    t('settings.categories.delete'));
  deleteBtn.type = 'button';
  deleteBtn.style.marginTop = '16px';
  const usedTotal = usageCount(row.name);
  if (usedTotal) {
    deleteBtn.disabled = true;
    content.append(deleteBtn, Object.assign(el('p', 'muted small'), {
      textContent: t('settings.categories.inUseBlocked', { count: usedTotal }),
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
      toast(t('settings.categories.deleted'));
      sheet.close();
      rerender();
    });
    content.append(deleteBtn);
  }

  const sheet = openSheet(row.name, content, { onClose: rerender });
}

// --- repetitions -----------------------------------------------------------
// The edit sheet and the shared labels live in ./recurrences.js: the expiry
// notice on the Add view opens the very same sheet.

async function buildRecurrencesCard(rerender, users, editable) {
  const card = el('div', 'card');
  card.append(el('h2', 'card-title', t('settings.recurrences.title')));

  const recs = await getLive('recurrences');
  if (!recs.length) {
    card.append(Object.assign(el('p', 'muted small'), {
      textContent: t('settings.recurrences.empty'),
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
      ? t('settings.recurrences.paused')
      : next
        ? t('settings.recurrences.next', { date: formatDate(next) })
        : t('settings.recurrences.ended');
    main.append(
      el('div', 'row-title', recurrenceTitle(rec, userName)),
      el('div', 'row-sub',
        `${recordTypeLabel(rec.record_type)} · ${frequencyLabel(rec.frequency)}`
        + ` · ${formatMoney(rec.template?.amount_cents)} · ${status}`),
    );
    line.append(icon, main);
    // Same amber vocabulary as the notice on the Add view.
    const expiring = isExpiring(rec, today);
    if (expiring) {
      line.append(el('div', 'row-badge expiring',
        t('settings.recurrences.expiring')));
    }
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
