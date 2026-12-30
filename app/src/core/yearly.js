// What an investment earned per year.
//
// The gain in portfolio.js says how much; this says how fast. It is the interest
// rate of a savings account that, given the same payments in and out on the same
// days, would have ended at the same value: the money-weighted return, the one a
// spreadsheet calls XIRR. Money put in last month weighs one month, and money
// put in ten years ago weighs ten years.
//
// Pure functions, like the ones it is built on: tests/js/yearly.test.mjs holds
// it to figures worked out by hand.

import { buildPositions, settlesInside } from './portfolio.js';
import { daysBetween, todayIso } from './util.js';

const DAYS_A_YEAR = 365;

// Under a year there is nothing to say per year: 3% in three weeks would be
// announced as 67%. A first payment a year old is not enough either, when nearly
// all of the money followed last month. So the money has to have been in for half
// a year on average as well, which is what twelve equal monthly payments come to.
const LEAST_DAYS = DAYS_A_YEAR;
const LEAST_AVERAGE_DAYS = 180;

// The rate is looked for as a logarithm, away from zero in both directions. This
// is far beyond any rate that can come out of real amounts.
const FARTHEST = 60;

const latest = (dates) => dates.reduce((a, b) => (b > a ? b : a), '');

/**
 * The position on the last day its result was known, and which day that is. Null
 * when it never was.
 *
 * What is still held is worth what its last price says, on that price's day. The
 * weeks since then have no result yet: counted in, they would make a fund nobody
 * has priced for a year look half as good as it is. An account that has its
 * interest recorded is known on that day too.
 */
function lastKnown(position, valuations) {
  const { asset, operations, priced, priceDate, held } = position;
  const prices = priced ? [priceDate] : [];
  if (!held) {
    // All of it came back, or an account was valued at nothing.
    const on = latest([...prices, ...operations.map((op) => op.date)]);
    return on ? { position, on } : null;
  }
  const on = latest(settlesInside(asset)
    ? [...prices, ...operations.filter((op) => op.kind === 'dividend').map((op) => op.date)]
    : prices);
  if (!on) return null;
  if (!operations.some((op) => op.date > on)) return { position, on };
  const [then] = buildPositions([asset], operations, valuations, { asOf: on });
  return { position: then, on };
}

// Every amount that crossed the line between the household and the asset, with
// what the household paid above zero. The value on the last known day is the
// last thing to come back.
function movements({ position, on }) {
  const moved = position.contributions.slice();
  if (!settlesInside(position.asset)) {
    for (const op of position.operations) {
      if (op.kind === 'dividend') moved.push({ date: op.date, cents: -op.amount_cents });
      else if (op.kind === 'fee') moved.push({ date: op.date, cents: op.amount_cents });
    }
  }
  moved.push({ date: on, cents: -position.valueCents });
  return moved;
}

// One amount per day, in date order. A sale and the purchase it pays for on the
// same day are money that never came home.
function byDay(moved) {
  const days = new Map();
  for (const { date, cents } of moved) days.set(date, (days.get(date) || 0) + cents);
  const flows = [...days].filter(([, cents]) => cents !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return flows.map(([date, cents]) => ({ date, cents, day: daysBetween(flows[0][0], date) }));
}

// What is in after each movement, with every amount brought to the last day at
// the rate `log`. At the right rate the last of these is zero.
function balances(flows, log) {
  const lastDay = flows[flows.length - 1].day;
  let balance = 0;
  return flows.map(({ day, cents }) => {
    balance += cents * Math.exp((log * (lastDay - day)) / DAYS_A_YEAR);
    return balance;
  });
}

const remainder = (flows, log) => balances(flows, log)[flows.length - 1];

// The rate nearest to zero that settles the flows, as a logarithm. With money
// going in and out there can be more than one, and the nearest is the one a
// reader would call right. Null when there is none.
function settle(flows) {
  const atZero = remainder(flows, 0);
  if (atZero === 0) return 0;
  const direction = atZero < 0 ? 1 : -1;
  const wrong = (log) => (remainder(flows, log) < 0) === (atZero < 0);
  let near = 0;
  let far = 0;
  for (let step = 0.02; ; step *= 1.1) {
    far += direction * step;
    if (Math.abs(far) > FARTHEST) return null;
    if (!wrong(far)) break;
    near = far;
  }
  for (let i = 0; i < 60; i += 1) {
    const middle = (near + far) / 2;
    if (wrong(middle)) near = middle;
    else far = middle;
  }
  return (near + far) / 2;
}

// Whether the money was in for long enough to speak of a year.
function longEnough(flows, log, until) {
  const lastDay = daysBetween(flows[0].date, until);
  const inside = balances(flows, log);
  const most = Math.max(...inside);
  let days = 0;
  let weighed = 0;
  inside.forEach((balance, i) => {
    if (balance <= most / 1e9) return;   // emptied, but for what rounding left
    const lasted = (i + 1 < flows.length ? flows[i + 1].day : lastDay) - flows[i].day;
    days += lasted;
    weighed += balance * lasted;
  });
  return days >= LEAST_DAYS && weighed / most >= LEAST_AVERAGE_DAYS;
}

// What a missing figure is waiting for. The money can have been in for years, and
// the last price be from the week it went in: then it is not time that is short.
function waitingFor(positions, today) {
  const since = positions.flatMap((one) => one.contributions).map(({ date }) => date).sort()[0];
  const outdated = positions.some((one) => one.held && (one.stale || !one.priced));
  return outdated && daysBetween(since, today) >= LEAST_DAYS ? 'price' : 'time';
}

/**
 * The yearly return of these positions together, or of one of them alone.
 *
 * `rate` is a fraction, and null when there is none to give. `missing` is then
 * what would bring one: `time`, or a recent `price`. It is null when neither
 * would, because nothing was paid in or no rate can explain the records.
 *
 * A holding that was never priced is left out. It is carried at what it cost,
 * and that would count here as money that earned nothing.
 *
 * @param {object[]} positions  as buildPositions returns them
 * @param {object[]} valuations
 * @returns {{ rate: number | null, missing: 'time' | 'price' | null }}
 */
export function yearlyReturn(positions, valuations, today = todayIso()) {
  const none = (missing = null) => ({ rate: null, missing });
  if (!positions.some((one) => one.contributions.length)) return none();

  const known = positions.map((one) => lastKnown(one, valuations)).filter(Boolean);
  const flows = byDay(known.flatMap(movements));
  const until = latest(known.map(({ on }) => on));
  if (!flows.length || daysBetween(flows[0].date, until) < LEAST_DAYS) {
    return none(waitingFor(positions, today));
  }
  if (flows[0].cents < 0) return none();   // money back before any went in

  // Nothing ever came back: no rate leads to zero, but the answer is plain.
  const lost = flows.every(({ cents }) => cents > 0);
  const log = lost ? 0 : settle(flows);
  if (log === null) return none();
  if (!longEnough(flows, log, until)) return none(waitingFor(positions, today));
  return { rate: lost ? -1 : Math.expm1(log), missing: null };
}
