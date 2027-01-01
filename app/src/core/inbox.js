// The payments that wait on this device for somebody to decide: what the server
// brought, what was said about each, and what the server still has to be told.
//
// Pure functions: each takes the inbox as it is and gives the next one. Talking
// to the server and keeping it on the device is in state/inbox.ts.
//
// What the server says is waiting is added to, and never replaces, what is here:
// a payment goes only when somebody decides, also if the server has lost it.

import { paymentId, readNotice } from './notice.js';

/** The shape below. Another one is from another version, and is let go. */
export const VERSION = 1;

/**
 * @typedef {import('./notice.js').Notice} Notice
 * @typedef {{
 *   version: number,
 *   key: string,
 *   box: string,
 *   heard: string | null,
 *   waiting: Notice[],
 *   decided: string[],
 *   past: string[],
 * }} Inbox
 *   `key` is for the shortcut, '' while this is off, and `box` is what the server
 *   knows this device by. `heard` is when the shortcut was last there. `decided`
 *   are notices the server has not been told about yet, and `past` the ids of
 *   payments that are settled: told again, they do not come back.
 */

/** @returns {Inbox} */
export const empty = () => ({
  version: VERSION, key: '', box: '', heard: null, waiting: [], decided: [], past: [],
});

/** @param {any} kept @returns {Inbox} */
export const restored = (kept) => (kept?.version === VERSION ? { ...empty(), ...kept } : empty());

/** More payments than anybody makes before an old notification is out of reach. */
const MOST_PAST = 1000;
/** What the server takes in one request. */
export const MOST_TOLD = 2000;

/**
 * What to tell the server now.
 * @param {Inbox} inbox
 */
export const toTell = ({ decided }) => decided.slice(0, MOST_TOLD);

/**
 * After the server has answered.
 * @param {Inbox} inbox
 * @param {{ waiting: Notice[], heard_at: string | null }} reply
 * @param {string[]} told  What it was told in the request.
 * @param {{ budget: string, own: string, here: (id: string) => boolean }} about
 *   `here` says whether the ledger has an entry with that id: added on another
 *   phone that was told as well, or just before this one was closed.
 * @returns {Inbox}
 */
export function received(inbox, reply, told, { budget, own, here }) {
  const sent = new Set(told);
  const decided = inbox.decided.filter((id) => !sent.has(id));
  const known = new Set([...decided, ...inbox.waiting.map((one) => one.id)]);
  const past = new Set(inbox.past);
  const settled = (notice) => {
    const reading = readNotice(notice, own);
    const id = paymentId(reading, notice.id, budget);
    // A shortcut started by hand can send one with nothing in it.
    return !reading.said || past.has(id) || here(id);
  };
  const all = [...inbox.waiting, ...reply.waiting.filter((one) => !known.has(one.id))];
  const over = all.filter(settled);
  return {
    ...inbox,
    heard: reply.heard_at ?? inbox.heard,
    waiting: all.filter((one) => !over.includes(one)),
    decided: [...decided, ...over.map((one) => one.id)],
  };
}

const ofPayment = ({ notices }) => (notice) => notices.includes(notice.id);

/**
 * Somebody has decided about a payment, either way.
 * @param {Inbox} inbox
 * @param {{ id: string, notices: string[] }} payment
 * @returns {Inbox}
 */
export function decide(inbox, payment) {
  const mine = ofPayment(payment);
  return {
    ...inbox,
    waiting: inbox.waiting.filter((one) => !mine(one)),
    decided: [...inbox.decided, ...inbox.waiting.filter(mine).map((one) => one.id)],
    past: [...inbox.past.filter((id) => id !== payment.id), payment.id].slice(-MOST_PAST),
  };
}

/**
 * Takes a decision back. `before` is the inbox as it was: the server may have been
 * told in the meantime and have no text any more.
 * @param {Inbox} inbox
 * @param {{ id: string, notices: string[] }} payment
 * @param {Inbox} before
 * @returns {Inbox}
 */
export function undo(inbox, payment, before) {
  const back = before.waiting.filter(ofPayment(payment));
  const ids = new Set(back.map((one) => one.id));
  return {
    ...inbox,
    waiting: [...back, ...inbox.waiting.filter((one) => !ids.has(one.id))]
      .sort((a, b) => (a.at < b.at ? -1 : Number(a.at > b.at))),
    decided: inbox.decided.filter((id) => !ids.has(id)),
    past: inbox.past.filter((id) => id !== payment.id),
  };
}

/** @param {Inbox} inbox @param {{ notices: string[] }} payment @returns {Inbox} */
export function putOff(inbox, payment) {
  const mine = ofPayment(payment);
  return { ...inbox, waiting: inbox.waiting.map((one) => (mine(one) ? { ...one, later: true } : one)) };
}
