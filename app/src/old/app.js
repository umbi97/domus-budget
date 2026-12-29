// App shell: hash router, navigation, header sync indicator, budget switcher.

import './style.css';
import { startSyncLoop, stopSyncLoop, syncNow, syncEvents } from '../core/sync.js';
import { activeBudget } from '../core/db.js';
import { refreshSession } from '../core/pairing.js';
import { materializeDue, catchUp } from '../core/recurring.js';
import { draw, watchTyping } from './draw.js';
import { initToastRegion, debounce, todayIso } from '../core/util.js';
import { t, getLanguage } from '../core/i18n.js';
import { APP_NAME } from '../core/config.js';
import { renderAdd } from './views/add.js';
import { renderMovements } from './views/movements.js';
import { renderStats } from './views/stats.js';
import { renderInvestments } from './views/investments.js';
import { renderSettings } from './views/settings.js';
import { renderHelp } from './views/help.js';
import {
  openBudgetSwitcher, openAttachCodeSheet, renderOnboarding,
} from './views/budgets.js';
import { openRefusedSheet } from './views/refused.js';

// Route names are identifiers, not labels: they stay English in every
// language, so a link or a bookmark means the same thing everywhere.
const ROUTES = {
  add: { render: renderAdd, refreshOnData: false },
  movements: { render: renderMovements, refreshOnData: true },
  stats: { render: renderStats, refreshOnData: true },
  investments: { render: renderInvestments, refreshOnData: true },
  // Settings is reached from the gear in the header, not from the bar. Four is
  // what the bottom bar can hold before the front door gets crowded, and the
  // four that earn the place are the ones you go to for something: settings is
  // configuration, visited rarely and on purpose, which is what a header
  // affordance is for.
  settings: { render: renderSettings, refreshOnData: true },
  // Reachable from Settings, one step further in for the same reason.
  help: { render: renderHelp, refreshOnData: false },
};

const STATE_LABELS = {
  syncing: { key: 'sync.syncing', cls: 'sync-busy' },
  synced: { key: 'sync.synced', cls: 'sync-ok' },
  read_only: { key: 'sync.readOnly', cls: 'sync-ok' },
  conflict: { key: 'sync.conflict', cls: 'sync-warn' },
  code_required: { key: 'sync.codeRequired', cls: 'sync-warn' },
  revoked: { key: 'sync.revoked', cls: 'sync-warn' },
  offline: { key: 'sync.offline', cls: 'sync-off' },
  unreachable: { key: 'sync.unreachable', cls: 'sync-off' },
  idle: { key: 'sync.idle', cls: 'sync-off' },
};

let currentRoute = null;

function routeName() {
  const name = location.hash.replace(/^#\/?/, '');
  return ROUTES[name] ? name : 'add';
}

// The shell's own text: markup ships English placeholders, the catalogue
// replaces them here.
function applyStaticText() {
  document.documentElement.lang = getLanguage();
  document.title = APP_NAME;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
}

async function renderRoute() {
  currentRoute = routeName();
  // [data-route] rather than .nav-item: the settings gear is one too, and it
  // is not always inside the bar.
  document.querySelectorAll('[data-route]').forEach((el) => {
    const active = el.dataset.route === currentRoute;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  await drawRoute();
  // A new screen starts at the top. Redrawing the one already open does not
  // come through here, and stays where it is.
  window.scrollTo(0, 0);
}

function drawRoute() {
  return draw(document.getElementById('view'), ROUTES[currentRoute].render);
}

function updateSyncPill({ state, pending, refused = 0 }) {
  const pill = document.getElementById('sync-pill');
  const label = STATE_LABELS[state] || STATE_LABELS.idle;
  const parts = [t(label.key, { count: refused })];
  // Said in every state, not only once synced: away from home is when somebody
  // has the time to look into it.
  if (refused > 0 && state !== 'conflict') {
    parts.push(t('sync.refused', { count: refused }));
  }
  if (pending > 0) parts.push(t('sync.pending', { count: pending }));
  pill.textContent = parts.join(' · ');
  pill.className = `sync-pill ${label.cls}`;
}

// Title, settings gear and pill are single elements shared by both layouts: the
// header bar on mobile, top and bottom of the sidebar on desktop. JS targets
// them by id either way, so nothing else has to know which layout is on screen.
const desktopLayout = matchMedia('(min-width: 900px)');

function placeChrome() {
  const pill = document.getElementById('sync-pill');
  const settings = document.getElementById('settings-link');
  const title = document.querySelector('.header-title');
  const nav = document.querySelector('.nav');
  const header = document.querySelector('.header');
  // Settings before the pill in both layouts. append() moves a node it already
  // holds, so the guards are what keep a second call from reordering them.
  if (desktopLayout.matches) {
    if (title.parentElement !== nav) nav.prepend(title);
    if (settings.parentElement !== nav) nav.append(settings);
    if (pill.parentElement !== nav) nav.append(pill);
  } else {
    if (title.parentElement !== header) header.prepend(title);
    if (pill.parentElement !== header) header.append(pill);
    if (settings.parentElement !== header) header.append(settings);
  }
}

// Budget names come from a remote server: text, never markup.
async function paintHeader() {
  const budget = await activeBudget();
  document.getElementById('budget-name').textContent =
    budget ? budget.name || t('app.defaultBudgetName') : APP_NAME;
  const role = document.getElementById('budget-role');
  role.classList.toggle('hidden-block', !budget || budget.role === 'editor');
}

async function boot() {
  // Tells the recovery timer in index.html that the module graph linked and
  // execution started. Anything that keeps this from running — a link error,
  // a throw, a hang — is what that timer is there to repair.
  window.__appBooted = true;
  applyStaticText();
  initToastRegion();
  // Ask the browser not to evict the app shell (Cache Storage) or the pending
  // movements (IndexedDB) under storage pressure. Idempotent, no UI prompt.
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

  const budget = await activeBudget();
  if (!budget) {
    // No budget connected: nothing to sync, nothing to materialize, and the
    // four screens have no data to show. First run goes straight to pairing.
    document.getElementById('budget-switch').disabled = true;
    document.querySelector('.nav').classList.add('hidden-block');
    // The gear lives in the header at this width, so hiding the bar does not
    // hide it: there is nothing to configure until a budget exists, and a link
    // to an empty Settings is a dead end on the one screen that must not have
    // one.
    document.getElementById('settings-link').classList.add('hidden-block');
    document.querySelector('.app').classList.add('no-budget');
    renderOnboarding(document.getElementById('view'));
    updateSyncPill({ state: 'idle', pending: 0 });
    return;
  }

  await paintHeader();
  document.getElementById('budget-switch')
    .addEventListener('click', openBudgetSwitcher);

  window.addEventListener('hashchange', renderRoute);
  desktopLayout.addEventListener('change', placeChrome);
  placeChrome();

  let refusedCount = 0;
  let revoked = !!budget.revoked;
  syncEvents.addEventListener('state', (e) => {
    refusedCount = e.detail.refused;
    updateSyncPill(e.detail);
    // Settings has the way back in, and was drawn before anybody knew.
    if (e.detail.state === 'revoked' && !revoked) {
      revoked = true;
      refresh();
    }
  });
  // sync applies batches in bursts: one redraw per burst, not per event.
  // Materialize first: a recurrence pulled from another device may be due.
  //
  // Not while somebody is typing on the screen, though: the new page would
  // replace the field and what is in it. It waits until they are done.
  const view = document.getElementById('view');
  const typing = watchTyping(view);
  let owed = false;
  const refresh = debounce(async () => {
    await materializeDue();
    if (!ROUTES[currentRoute]?.refreshOnData) return;
    owed = typing();
    if (!owed) drawRoute();
  }, 300);
  view.addEventListener('focusout', () => { if (owed) refresh(); });
  syncEvents.addEventListener('data', refresh);
  // The pill is where a stalled sync is noticed, so it is also where the way
  // out of "no code", "access revoked" and "refused" has to be.
  document.getElementById('sync-pill').addEventListener('click', async () => {
    const current = await activeBudget();
    if (!current.token || current.revoked) openAttachCodeSheet();
    else if (refusedCount) openRefusedSheet(refresh);
    else syncNow();
  });

  // Occurrences coming due while the app stays open (PWA left running over
  // midnight — the 30s sync loop only reacts to data changes, not to dates):
  // re-check on a slow interval and whenever the tab becomes visible again.
  // Through the same debounced redraw a sync uses: the sync inside catchUp may
  // be asking for one as well.
  let materializeDay = todayIso();
  const registerDue = async () => {
    if (await catchUp()) refresh();
  };
  const materializeOnNewDay = async () => {
    if (todayIso() === materializeDay) return;
    materializeDay = todayIso();
    await registerDue();
  };
  setInterval(materializeOnNewDay, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) materializeOnNewDay();
  });

  // The service worker is registered by the classic script in index.html, not
  // from here: a module that fails to link cannot be the thing that fetches
  // its own replacement.

  // A revocation or a role change is noticed here rather than on the first
  // refused write; unreachable is an ordinary answer and changes nothing.
  refreshSession(budget).then((outcome) => {
    if (outcome === 'changed') location.reload();
    else if (outcome === 'revoked') stopSyncLoop();
  });

  // What this device already holds first, so opening the app never waits for a
  // server; then the first sync, and anything that came due while closed.
  startSyncLoop();
  await renderRoute();
  await registerDue();
}

boot();
