// A new entry somebody has begun and not saved, kept on this device.
//
// It is what was typed, not what it means: an amount is still "12,50+3". So on
// the way back it has to be read against the budget as it is now, where a
// person, a category or an investment may have gone in the meantime, and against
// the language of now, where a comma may mean something else.

import { placer } from './categories.js';

/** The shape below. Another one is from another version, and is let go. */
export const VERSION = 1;

/**
 * @typedef {'transaction' | 'invoice' | 'contract' | 'operation'} FormName
 * @typedef {Record<string, any>} Values
 * @typedef {{
 *   version: number,
 *   since: string,
 *   separator: string,
 *   kind: string,
 *   text: string,
 *   step: 'amount' | 'details',
 *   opened: boolean,
 *   forms: Partial<Record<FormName, Values>>,
 * }} Draft
 */

/** Nothing worth finding again. @param {Pick<Draft, 'text' | 'forms'>} draft */
export const isBlank = ({ text, forms }) => !text.trim() && !Object.keys(forms).length;

// "1,234" is one and a bit in Italian, and a thousand and more in English.
const respell = (text) => text.replace(/[.,]/g, (mark) => (mark === ',' ? '.' : ','));

const without = (values, ...names) => Object.fromEntries(
  Object.entries(values).filter(([name]) => !names.includes(name)));

/**
 * The draft as the forms of today can take it, or null if there is none.
 * What cannot be kept is left out, and the form starts from what it always
 * starts from.
 * @param {Draft | null | undefined} draft
 * @param {{ users: { id: string }[], categories: any[], assets: any[] }} budget
 * @param {string} separator the decimal separator of now
 * @returns {Draft | null}
 */
export function fitting(draft, { users, categories, assets }, separator) {
  if (draft?.version !== VERSION || isBlank(draft)) return null;
  const spelled = draft.separator === separator ? (text) => text : respell;
  const known = new Set(users.map((user) => user.id));

  const place = (filing) => {
    if (!filing?.category) return filing;
    const { category, subcategory, category_id, subcategory_id } = placer(categories)(filing);
    const row = categories.find((one) => one.name === category);
    if (!row) return null;
    return row.subcategories.includes(subcategory)
      ? { category, subcategory, category_id, subcategory_id }
      : { category, category_id, subcategory: '', subcategory_id: '' };
  };
  const filed = (values) => {
    if (!values.filing) return values;
    const filing = place(values.filing);
    return filing ? { ...values, filing } : without(values, 'filing');
  };
  const peopled = (values) => {
    const left = (values.people ?? []).filter((id) => known.has(id));
    return left.length ? { ...values, people: left } : without(values, 'people', 'split');
  };
  const owned = (values) => (known.has(values.person) ? values : without(values, 'person'));
  const only = (parts, change = (one) => one) => Object.fromEntries(Object.entries(parts ?? {})
    .filter(([id]) => known.has(id)).map(([id, part]) => [id, change(part)]));

  /** @type {Record<FormName, (values: Values) => Values>} */
  const read = {
    transaction: (values) => {
      const kept = peopled(filed(values));
      return kept.split ? {
        ...kept,
        split: { ...kept.split, typed: only(kept.split.typed, spelled), weights: only(kept.split.weights) },
      } : kept;
    },
    invoice: owned,
    contract: owned,
    operation: (values) => {
      const kept = peopled(filed(values));
      const there = assets.some((one) => one.id === kept.asset && !one.closed);
      return {
        ...(there ? kept : without(kept, 'asset')),
        quantity: spelled(kept.quantity ?? ''),
        fees: spelled(kept.fees ?? ''),
      };
    },
  };
  return {
    ...draft,
    separator,
    text: spelled(draft.text),
    forms: Object.fromEntries(Object.entries(draft.forms)
      .map(([name, values]) => [name, read[name](values)])),
  };
}
