// Category taxonomy over the synced `categories` table.
// /taxonomy/<lang>.json is only the pre-first-sync fallback (and the server's
// seed); once rows arrive, the table is the source of truth.
// No module-level cache: a sync can change the taxonomy at any time and
// IndexedDB reads are cheap.

import { getLive } from './db.js';
import { getLanguage, getLocale, FALLBACK_LANG } from './i18n.js';

// Live category rows ordered by sort_order. Falls back to synthetic,
// never-persisted rows built from the seed file when the store is empty
// (writing them would diverge from the ids the server seeds).
//
// Which seed file is a guess: the client cannot know which language the
// server seeded with, so it shows its own. That only matters before the
// first sync, after which the real rows replace these — in whatever language
// they were created, because by then they are data, not translations.
export async function getCategoryRows() {
  const rows = await getLive('categories');
  if (rows.length) {
    return rows.sort((a, b) => a.sort_order - b.sort_order
      || a.name.localeCompare(b.name, getLocale()));
  }
  const file = await loadSeed(getLanguage());
  return Object.entries(file).map(([name, entry], index) => ({
    id: null,
    name,
    icon: entry.icon || '',
    sort_order: index,
    subcategories: entry.subcategories || [],
  }));
}

async function loadSeed(lang) {
  try {
    const response = await fetch(`/taxonomy/${lang}.json`);
    if (response.ok) return response.json();
  } catch { /* offline and not precached: fall through */ }
  if (lang === FALLBACK_LANG) return {};
  return loadSeed(FALLBACK_LANG);
}

// { name: [subcategories...] } — the shape all views consume.
export async function getTaxonomy() {
  const out = {};
  for (const row of await getCategoryRows()) {
    out[row.name] = row.subcategories;
  }
  return out;
}

// What to offer when editing a record that carries `current`: the list, and
// `current` itself when the list no longer has it. An entry keeps the category
// it was saved with after somebody renames or deletes that category on another
// device, and it still has to open, be corrected and be deleted.
export function choicesIncluding(names, current) {
  const choices = names.map((name) => ({ name, missing: false }));
  if (current && !names.includes(current)) {
    choices.push({ name: current, missing: true });
  }
  return choices;
}

// Map(name -> { id, icon, slot, sort_order, row }). `slot` feeds the chart
// palette: it follows sort_order (stable across deletions), not array index.
export async function getCategoryMeta() {
  const meta = new Map();
  for (const row of await getCategoryRows()) {
    meta.set(row.name, {
      id: row.id,
      icon: row.icon,
      slot: row.sort_order % 8,
      sort_order: row.sort_order,
      row,
    });
  }
  return meta;
}

// Deterministic palette slot for a category no longer in the taxonomy
// (renamed or deleted while historical movements still reference it).
export function orphanSlot(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 8;
}
