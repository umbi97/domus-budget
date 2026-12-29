// Query helpers over the local replica: autocomplete sources and
// invoice numbering. All contextual filters required by the spec live here.

import { getLive } from './db.js';

// Case and accents never tell two texts apart.
export function normalize(text) {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Rank candidate strings by frequency, then by most recent use.
function rank(entries, query) {
  const q = normalize(query);
  const stats = new Map();
  for (const { value, date } of entries) {
    const trimmed = (value || '').trim();
    if (!trimmed) continue;
    if (q && !normalize(trimmed).includes(q)) continue;
    const stat = stats.get(trimmed) || { count: 0, last: '' };
    stat.count += 1;
    if ((date || '') > stat.last) stat.last = date || '';
    stats.set(trimmed, stat);
  }
  return [...stats.entries()]
    .sort((a, b) => b[1].count - a[1].count || (b[1].last > a[1].last ? 1 : -1))
    .map(([value]) => value)
    .slice(0, 8);
}

export async function transactionSubjects(query) {
  const rows = await getLive('transactions');
  return rank(rows.map((r) => ({ value: r.subject, date: r.date })), query);
}

// Before there is a subject, any description used so far.
export async function descriptionsForSubject(subject, query) {
  const rows = await getLive('transactions');
  const target = normalize(subject.trim());
  const matching = target
    ? rows.filter((r) => normalize(r.subject) === target) : rows;
  return rank(matching.map((r) => ({ value: r.description, date: r.date })), query);
}

// Category/subcategory of the most recent movement sharing the same
// Subject+Description pair — the entry form uses it to fill both in advance.
// Comparison is normalized (case and accents ignored), like the suggestions.
// → the labels of that movement and its date, or null. They are as it was last
// stored, so they still have to be placed: see placer in categories.js.
export async function lastCategoryForPair(subject, description) {
  const wantedSubject = normalize(subject.trim());
  const wantedDescription = normalize(description.trim());
  if (!wantedSubject || !wantedDescription) return null;

  let best = null;
  for (const row of await getLive('transactions')) {
    if (!row.category) continue;
    if (normalize(row.subject) !== wantedSubject) continue;
    if (normalize(row.description) !== wantedDescription) continue;
    // most recent by movement date; same date → last edited wins
    const newer = !best
      || row.date > best.date
      || (row.date === best.date && (row.updated_at || '') > (best.updated_at || ''));
    if (newer) best = row;
  }
  if (!best) return null;
  const { category_id, category, subcategory_id, subcategory, date } = best;
  return { category_id, category, subcategory_id, subcategory, date };
}

export async function invoiceSubjectsForUser(userId, query) {
  const rows = (await getLive('invoices')).filter((r) => r.user_id === userId);
  return rank(rows.map((r) => ({ value: r.subject, date: r.issue_date })), query);
}

export async function invoiceNotesForUser(userId, query) {
  const rows = (await getLive('invoices')).filter((r) => r.user_id === userId);
  return rank(rows.map((r) => ({ value: r.notes, date: r.issue_date })), query);
}

export async function contractorsForUser(userId, query) {
  const rows = (await getLive('contracts')).filter((r) => r.user_id === userId);
  return rank(rows.map((r) => ({ value: r.contractor, date: r.payment_date })), query);
}

export async function contractNotesForUser(userId, query) {
  const rows = (await getLive('contracts')).filter((r) => r.user_id === userId);
  return rank(rows.map((r) => ({ value: r.notes, date: r.payment_date })), query);
}

// Next free invoice number for a user in a given year (proposal only —
// the server enforces uniqueness at sync time).
export async function nextInvoiceNumber(userId, year, excludeId = null) {
  const rows = (await getLive('invoices')).filter(
    (r) => r.user_id === userId && r.year === year && r.id !== excludeId,
  );
  return rows.reduce((max, r) => Math.max(max, r.number), 0) + 1;
}
