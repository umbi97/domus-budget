// Changing a category, and everything that is filed under it.
//
// Entries carry the name of their category, not an id, so a new name has to be
// written on every one of them, and on the repetitions that will write more.

/** How many entries are filed under a category, or under one part of it. */
export const filedUnder = (transactions, category, subcategory) => (
  transactions.filter((row) => row.category === category
    && (subcategory === undefined || row.subcategory === subcategory)).length);

/**
 * The rows to write when `category` becomes `{ name, icon, subcategories }`.
 *
 * Each subcategory is `{ was, name }`: what it was called, null for a new one.
 * All the names are changed in one pass over the rows as they were, so two
 * subcategories can also take each other's.
 */
export function reworked(category, { name, icon, subcategories }, transactions, recurrences) {
  const renamed = new Map(subcategories
    .filter((one) => one.was && one.was !== one.name)
    .map((one) => [one.was, one.name]));
  const affected = (row) => row.category === category.name
    && (name !== category.name || renamed.has(row.subcategory));
  const moved = (row) => ({
    ...row, category: name, subcategory: renamed.get(row.subcategory) ?? row.subcategory,
  });
  return {
    category: { ...category, name, icon, subcategories: subcategories.map((one) => one.name) },
    transactions: transactions.filter(affected).map(moved),
    recurrences: recurrences
      .filter((row) => row.record_type === 'transaction' && affected(row.template))
      .map((row) => ({ ...row, template: moved(row.template) })),
  };
}
