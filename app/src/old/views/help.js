// Help: the user manual, in the app rather than in a file nobody opens on a
// phone. Content lives in ../../i18n/help.<lang>.js and is loaded on demand —
// it is the bulkiest text the app ships and no other screen needs it.
//
// Blocks are data, never markup: the same rule as everywhere else, so a
// translation can never introduce HTML.

import { el } from '../components.js';
import { t, getLanguage, FALLBACK_LANG } from '../../core/i18n.js';

const LOADERS = {
  en: () => import('../../i18n/help.en.js'),
  it: () => import('../../i18n/help.it.js'),
};

async function loadHelp() {
  const load = LOADERS[getLanguage()] || LOADERS[FALLBACK_LANG];
  const module = await load();
  return module.default;
}

function renderBlock(block) {
  switch (block.type) {
    case 'h3':
      return el('h3', 'card-title', block.text);
    case 'ul': {
      const list = el('ul', 'help-list');
      for (const item of block.items) list.append(el('li', '', item));
      return list;
    }
    case 'steps': {
      const list = el('ol', 'help-steps');
      for (const item of block.items) list.append(el('li', '', item));
      return list;
    }
    case 'note': {
      const note = el('p', 'banner');
      note.textContent = block.text;
      return note;
    }
    default:
      return el('p', 'help-text', block.text);
  }
}

export async function renderHelp(container) {
  const intro = el('div', 'card');
  intro.append(
    el('h2', 'card-title', t('help.title')),
    el('p', 'muted small', t('help.intro')),
  );
  container.append(intro);

  let sections;
  try {
    sections = await loadHelp();
  } catch {
    // Precached in SHELL, so this means a broken cache rather than no
    // network. Say what is true instead of blaming the connection.
    const failed = el('div', 'card');
    failed.append(el('p', 'muted small', t('help.unavailable')));
    container.append(failed);
    return;
  }

  for (const section of sections) {
    const card = el('div', 'card');
    const box = document.createElement('details');
    box.className = 'help-section';
    const summary = document.createElement('summary');
    summary.className = 'help-summary';
    summary.textContent = section.title;
    box.append(summary);
    for (const block of section.blocks) box.append(renderBlock(block));
    card.append(box);
    container.append(card);
  }
}
