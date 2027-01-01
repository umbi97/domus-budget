// From the movements in a bank's file to entries of the household: which of them
// are here already, whose names are known, and what is stored in the end.
//
// Pure functions, no DOM and no IndexedDB. Reading the file is in statement.js,
// and writing to the budget in state/imports.ts.

import { normalize } from './data.js';
import { stored } from './kinds.js';
import { splitBy } from './split.js';

/**
 * @typedef {import('./statement.js').Item & { id: string }} Movement
 *
 * @typedef {'imported' | 'deleted' | 'similar' | 'currency' | 'problem'} Why
 *   Why one is left out unless somebody asks for it.
 *
 * @typedef {{ why: Why, table?: 'transactions' | 'invoices' | 'contracts', row?: any }} Finding
 *
 * @typedef {{
 *   id: string, name: string, out: boolean, kind: 'income' | 'expense' | 'refund',
 *   category_id?: string, category: string, subcategory_id?: string, subcategory: string,
 *   known: boolean,
 *   people: string[] | null, items: Movement[],
 * }} Group
 *   Movements with the same name, to file together. `people` is null for those of
 *   the whole file.
 */

/* --- which movement it is ------------------------------------------------- */

const PREFIX = 'import-';

/** Whether an entry came from a file. The id is all that says so. */
export const isImported = (id) => id.startsWith(PREFIX);

/** What the ids of entries from a bank's notification start with: notice.js. */
export const NOTICE = 'notice-';
export const isNoticed = (id) => id.startsWith(NOTICE);

// Not for keeping anything secret, only for telling texts apart: 53 bits of
// each, with two different seeds. Browsers have a proper one, but they refuse it
// to a page that did not come over HTTPS, and at home many do not.
function digest(text, seed) {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
}

/** What a text is known by, always the same and never that of another. */
export const fingerprint = (text) => `${digest(text, 1)}${digest(text, 2)}`;

/**
 * Gives every movement the id its entry will have, worked out from what it says.
 * So the same file, or another that covers some of the same days, gives the same
 * ids: on this device, on another, or months later. Two coffees on the same day
 * are the first and the second of that day.
 * @param {import('./statement.js').Item[]} items
 * @param {string} budget  What every device calls this budget.
 * @returns {Movement[]}
 */
export function identify(items, budget) {
  const seen = new Map();
  return items.map((item) => {
    const says = [budget, item.day, item.cents, item.name, item.details].join('\n').toLowerCase();
    const place = (seen.get(says) ?? 0) + 1;
    seen.set(says, place);
    return { ...item, id: `${PREFIX}${fingerprint(`${says}\n${place}`)}` };
  });
}

/* --- what is here already -------------------------------------------------- */

// An entry is written down on the day, and the bank takes up to a few to count
// it. Two imported ones were both dated by the bank.
const NEAR = 5;
const nearFile = (row) => (isImported(row.id) ? 0 : NEAR);

const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 864e5;

/**
 * Which movements not to add, and why. One that looks like an entry somebody
 * typed is `similar` to it, and nothing more: the amount is the same and the day
 * close. Each entry stands for one movement only, the closest.
 *
 * Invoices and contracts count too. They are income the day they are paid, and
 * the transfer that paid them would be the same money again.
 * @param {Movement[]} items
 * @param {{ transactions: any[], invoices: any[], contracts: any[] }} replica
 * @param {{ gone?: Set<string>, currency?: string, near?: (row: { id: string }) => number }} [more]
 *   `gone` holds the ids of entries that were deleted; `currency` is that of the
 *   budget; `near` is how many days an entry can be away, below zero for never.
 * @returns {Map<string, Finding>}
 */
export function findings(
  items, { transactions, invoices, contracts }, { gone, currency, near = nearFile } = {},
) {
  const found = new Map();
  const here = new Set(transactions.map((row) => row.id));
  for (const item of items) {
    if (item.problem) found.set(item.id, { why: 'problem' });
    else if (here.has(item.id)) found.set(item.id, { why: 'imported' });
  }

  const byCents = new Map();
  const offer = (table, row, date, cents) => {
    if (!date || (table === 'transactions' && found.has(row.id))) return;
    if (!byCents.has(cents)) byCents.set(cents, []);
    byCents.get(cents).push({ table, row, day: dayNumber(date), near: near(row) });
  };
  for (const row of transactions) {
    offer('transactions', row, row.date,
      row.direction === 'income' ? row.amount_cents : -row.amount_cents);
  }
  for (const row of invoices) offer('invoices', row, row.payment_date, row.amount_cents);
  for (const row of contracts) offer('contracts', row, row.payment_date, row.amount_cents);

  const pairs = [];
  for (const item of items) {
    if (found.has(item.id)) continue;
    for (const one of byCents.get(item.cents) ?? []) {
      const apart = Math.abs(one.day - dayNumber(item.day));
      if (apart <= one.near) pairs.push({ item, one, apart });
    }
  }
  const taken = new Set();
  for (const { item, one } of pairs.sort((a, b) => a.apart - b.apart)) {
    if (found.has(item.id) || taken.has(one.row)) continue;
    taken.add(one.row);
    found.set(item.id, { why: 'similar', table: one.table, row: one.row });
  }

  for (const item of items) {
    if (found.has(item.id)) continue;
    if (gone?.has(item.id)) found.set(item.id, { why: 'deleted' });
    else if (currency && item.currency && item.currency !== currency) {
      found.set(item.id, { why: 'currency' });
    }
  }
  return found;
}

/* --- names ---------------------------------------------------------------- */

// The number of the card, of the shop, of the transfer, the date and the time:
// what changes every time the same shop is paid.
const isNoise = (word) => /\*|(?:\d.*){3}|^\d+$/.test(word);

const wordsOf = (text) => normalize(text).split(/[^\p{L}\p{N}&*]+/u).filter(Boolean);

/** What two texts from the same shop have in common. */
export function keyOf(text) {
  const words = wordsOf(text);
  return (words.some((word) => !isNoise(word)) ? words.filter((word) => !isNoise(word)) : words)
    .join(' ');
}

/** A name to propose: the text of the bank without what changes every time. */
export function nameOf(text) {
  const kept = text.split(' ').filter((word) => !isNoise(word.replace(/^[^\p{L}\p{N}*]+|[^\p{L}\p{N}*]+$/gu, '')));
  return kept.join(' ').replace(/^[\s\-–,.;:/]+|[\s\-–,.;:/]+$/g, '') || text;
}

const BETWEEN = ' · ';
// Shorter than this, a name is found inside everything.
const SHORTEST = 3;

/**
 * What the household's entries say about names: under which category each was
 * filed the last time, and what the bank called it.
 * @param {any[]} transactions
 */
export function recall(transactions) {
  const exact = { out: new Map(), in: new Map() };
  const names = { out: new Map(), in: new Map() };
  const when = (row) => `${row.date} ${row.updated_at ?? ''}`;
  const inOrder = [...transactions].sort((a, b) => (when(a) < when(b) ? -1 : 1));
  for (const row of inOrder) {
    const name = (row.subject ?? '').trim();
    const key = keyOf(name);
    if (!key || !row.category || !row.subcategory) continue;
    const refund = row.direction === 'expense' && row.amount_cents < 0;
    const way = row.direction === 'income' || refund ? 'in' : 'out';
    const memory = {
      name,
      kind: refund ? 'refund' : row.direction,
      category_id: row.category_id,
      category: row.category,
      subcategory_id: row.subcategory_id,
      subcategory: row.subcategory,
    };
    exact[way].set(key, memory);
    names[way].set(key, memory);
    // The text of the bank is in the description of what came from it: whatever
    // name it was given, the next one with that text gets it as well.
    if (isImported(row.id) || isNoticed(row.id)) {
      const said = keyOf((row.description ?? '').split(BETWEEN)[0]);
      if (said) exact[way].set(said, memory);
    }
  }
  return { exact, names };
}

function remembered({ exact, names }, way, item) {
  const known = exact[way].get(keyOf(item.name));
  if (known) return known;
  // "POS 12/12 ESSELUNGA MILANO" has in it a name somebody typed once.
  const text = ` ${keyOf(`${item.name} ${item.details}`)} `;
  let best = '';
  for (const key of names[way].keys()) {
    if (key.length >= SHORTEST && key.length > best.length && text.includes(` ${key} `)) best = key;
  }
  return names[way].get(best);
}

/**
 * Movements by name, with what is known about each: those with more to file
 * first. Money that comes back from where some was spent is taken for a refund.
 * @param {Movement[]} items
 * @param {ReturnType<typeof recall>} memory
 * @param {(memory: any) => { category: string, subcategory: string } | null} place
 *   The same place as it is now, or null when it is gone.
 * @returns {Group[]}
 */
export function gather(items, memory, place) {
  const groups = new Map();
  const asked = new Map();
  for (const item of items) {
    const out = item.cents < 0;
    const text = `${out}\n${item.name}\n${item.details}`;
    if (!asked.has(text)) {
      const own = remembered(memory, out ? 'out' : 'in', item);
      const spent = !own && !out && remembered(memory, 'out', item);
      const known = own || (spent && { ...spent, kind: 'refund' });
      asked.set(text, { known, filed: known ? place(known) : null });
    }
    const { known, filed } = asked.get(text);
    const id = `${out ? 'out' : 'in'}:${known ? `=${known.kind}:${known.name}` : keyOf(item.name)}`;
    if (!groups.has(id)) {
      groups.set(id, {
        id,
        name: known ? known.name : '',
        out,
        kind: known ? known.kind : out ? 'expense' : 'income',
        ...(filed ?? { category: '', subcategory: '' }),
        known: !!filed,
        people: null,
        items: [],
      });
    }
    groups.get(id).items.push(item);
  }
  const size = (group) => Math.abs(group.items.reduce((sum, item) => sum + item.cents, 0));
  const all = [...groups.values()];
  const names = all.map((group) => group.name || properName(group.items));
  const short = withoutCommon(names.filter((_, i) => !all[i].name));
  return all
    .map((group, i) => ({ ...group, name: group.name || short.get(names[i]) }))
    .sort((a, b) => b.items.length - a.items.length || size(b) - size(a)
      || (a.name < b.name ? -1 : 1));
}

const FEWEST = 4;

/**
 * Most lines of a bank open with the same words, "Card payment", or close with them,
 * "Card no.", and the shop is what is between. Those many different names have in
 * common are left out of the name to propose; the entry keeps the whole text in its
 * description.
 * @param {string[]} names
 * @returns {Map<string, string>}  From each name to what is left of it.
 */
export function withoutCommon(names) {
  const lists = [...new Set(names)].map((name) => name.split(' '));
  const opened = withoutOpening(lists);
  const closed = withoutOpening(opened.map((words) => [...words].reverse()));
  return new Map(lists.map((words, i) => [words.join(' '), closed[i].reverse().join(' ')]));
}

// A word goes with the ones before it only while most names still have it: "Card
// payment Amazon" is where it stops. A name that is nothing but those stays whole.
function withoutOpening(lists) {
  const tree = { count: lists.length, next: new Map() };
  for (const words of lists) {
    let at = tree;
    for (const word of words.map(normalize)) {
      if (!at.next.has(word)) at.next.set(word, { count: 0, next: new Map() });
      at = at.next.get(word);
      at.count += 1;
    }
  }
  return lists.map((words) => {
    let at = tree;
    let cut = 0;
    while (cut < words.length) {
      const next = at.next.get(normalize(words[cut]));
      if (next.count < FEWEST || next.count * 3 < lists.length
        || (cut && next.count * 3 < at.count * 2)) break;
      at = next;
      cut += 1;
    }
    return words.slice(cut < words.length ? cut : 0);
  });
}

// As the bank writes it, when it always writes the same.
function properName(items) {
  const [{ name }] = items;
  const steady = items.every((item) => item.name === name)
    && !name.split(' ').some((word) => /\*|(?:\d.*){3}/.test(word));
  return steady ? name : nameOf(name);
}

/**
 * One movement on its own, to be filed apart from the others of its name.
 * @param {Group[]} groups
 * @param {string} itemId
 * @returns {Group[]}
 */
export function setApart(groups, itemId) {
  return groups.flatMap((group) => {
    const one = group.items.find((item) => item.id === itemId);
    if (!one || group.items.length === 1) return [group];
    return [
      { ...group, items: group.items.filter((item) => item !== one) },
      { ...group, id: `one:${itemId}`, items: [one] },
    ];
  });
}

/* --- the entries ----------------------------------------------------------- */

// The most the server takes for a text.
const LONGEST = 2000;

/**
 * What the bank wrote, next to the name the entry has. Nothing it already says.
 * @param {string} subject
 * @param {{ name: string, details: string }} item
 */
export const descriptionOf = (subject, { name, details }) => (
  [name === subject ? '' : name, details].filter(Boolean).join(BETWEEN));

/**
 * The entries to store: the chosen movements of the groups that have a category.
 * @param {Group[]} groups
 * @param {(item: Movement) => boolean} chosen
 * @param {string[]} everyone  Whose they are, unless their group says otherwise.
 */
export function entriesOf(groups, chosen, everyone) {
  return groups.filter((group) => group.category && group.subcategory).flatMap((group) => {
    const people = (group.people ?? everyone).map((user_id) => ({ user_id, weight: 1 }));
    const subject = group.name.trim();
    return group.items.filter(chosen).map((item) => {
      const amount = stored(group.kind, Math.abs(item.cents));
      return {
        id: item.id,
        date: item.day,
        ...amount,
        subject: subject.slice(0, LONGEST),
        description: descriptionOf(subject, item).slice(0, LONGEST),
        category: group.category,
        subcategory: group.subcategory,
        shares: splitBy(amount.amount_cents, people),
      };
    });
  });
}
