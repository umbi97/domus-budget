// Which category an entry is filed under, and what it takes to change one.
//
// An entry, and the template of a repetition, says it by id. It carries the
// names too, which are what is left to show when the category is gone. So a
// category changes name in one place, and the names on the entries follow: here
// when they are read, and in what the server sends the next time.
//
// server/filing.py files entries by the same rule. tests/filing-cases.json holds
// both to it.

import { uuid } from './util.js';

const compare = (a, b) => (a < b ? -1 : Number(a > b));

/**
 * Files entries under these categories: `(entry) => entry` with the ids and the
 * names in agreement. The id decides. Without one, or with that of a category
 * that is gone, the name does. What neither can place is left as it came.
 */
export function placer(categories) {
  // Two devices can each make a category with the same name. Going by name, it
  // is the older one. (Without an id: the starting set, shown and not stored.)
  const rows = categories.filter((one) => one.id)
    .sort((a, b) => compare(a.created_at || '', b.created_at || '') || compare(a.id, b.id));
  const byId = new Map(rows.map((one) => [one.id, one]));
  const byName = new Map(rows.map((one) => [one.name, one]).reverse()); // the last one stays
  return (entry) => {
    const found = byId.get(entry.category_id) ?? byName.get(entry.category);
    if (!found) return entry;
    const parts = found.parts ?? [];
    const part = parts.find((one) => one.id === entry.subcategory_id)
      ?? parts.find((one) => one.name === entry.subcategory);
    const place = {
      category_id: found.id,
      category: found.name,
      subcategory_id: part ? part.id : entry.subcategory_id,
      subcategory: part ? part.name : entry.subcategory,
    };
    // Most entries are in order: those are not copied.
    return Object.keys(place).every((field) => place[field] === entry[field])
      ? entry : { ...entry, ...place };
  };
}

/** The same for a row of any table, whichever part of it is filed. */
export function placedRow(table, row, place) {
  if (table === 'transactions') return place(row);
  if (table !== 'recurrences' || row.record_type !== 'transaction') return row;
  const template = place(row.template);
  return template === row.template ? row : { ...row, template };
}

/**
 * What a form is about to save, filed. A form gives the names only. Where they
 * are those `existing` goes by now, so is the place, even if another category
 * shares the name.
 */
export function filed(table, values, existing, categories) {
  const place = placer(categories);
  const file = (entry, saved) => {
    const was = saved && place(saved);
    const same = was?.category === entry.category;
    return place({
      ...entry,
      category_id: (same && was.category_id) || '',
      subcategory_id: (same && was.subcategory === entry.subcategory && was.subcategory_id) || '',
    });
  };
  if (table === 'transactions') return file(values, existing);
  if (table === 'recurrences' && values.record_type === 'transaction') {
    return { ...values, template: file(values.template, existing?.template) };
  }
  return values;
}

/** How many entries are filed under a category, or under one part of it. */
export const filedUnder = (transactions, category, subcategory) => (
  transactions.filter((row) => row.category_id === category.id
    && (subcategory === undefined || row.subcategory === subcategory)).length);

/**
 * The rows to write when `category` becomes `{ name, icon, parts }`, and how
 * many entries go by another name from then on.
 *
 * Each part is `{ id, was, name }`: `was` is what it was called, null for a new
 * one, which has no id either.
 *
 * Only the category is written. A server from before version 1.2 gives no ids to
 * subcategories, though, and goes by the names on the entries: under one of
 * those the new names have to be written on each. All in one pass over the rows
 * as they were, so two subcategories can also take each other's.
 */
export function reworked(category, { name, icon, parts }, transactions, recurrences) {
  const renamed = new Map(parts
    .filter((one) => one.was && one.was !== one.name)
    .map((one) => [one.was, one.name]));
  const affected = (row) => row.category_id === category.id
    && (name !== category.name || renamed.has(row.subcategory));
  const moved = (row) => ({
    ...row, category: name, subcategory: renamed.get(row.subcategory) ?? row.subcategory,
  });
  const entries = transactions.filter(affected);
  const next = { ...category, name, icon, subcategories: parts.map((one) => one.name) };
  if (category.parts) {
    next.parts = parts.map((one) => ({ id: one.id ?? uuid(), name: one.name }));
    return { category: next, transactions: [], recurrences: [], count: entries.length };
  }
  return {
    category: next,
    transactions: entries.map(moved),
    recurrences: recurrences
      .filter((row) => row.record_type === 'transaction' && affected(row.template))
      .map((row) => ({ ...row, template: moved(row.template) })),
    count: entries.length,
  };
}
