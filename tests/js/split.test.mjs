// Dividing an amount between people: the rule, which the server is held to as
// well, and what a form makes of the parts while they are being typed.

import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const {
  EQUALLY, areEqual, divide, formatPartInput, formatPercentInput, occurrenceShares, parsePercent, peopleIn, peopleOf,
  saidAs, simplest, splitBy, splitOf,
} = await import('../../app/src/core/split.js');
const { splitEqually } = await import('../../app/src/core/util.js');

const { cases } = JSON.parse(await readFile(new URL('../split-cases.json', import.meta.url), 'utf8'));

const people = ['ann', 'bob', 'cat'];
const parts = (...weights) => weights.map((weight, i) => ({ user_id: people[i], weight }));
const cents = (shares) => shares.map((share) => share.share_cents);
const sum = (numbers) => numbers.reduce((total, one) => total + one, 0);

/* --- the rule ------------------------------------------------------------- */

for (const { it, cents: amount, weights, shares } of cases) {
  test(`the rule ${it}`, () => {
    const list = weights.map((weight, i) => ({ user_id: `u${i}`, weight }));
    assert.deepEqual(splitBy(amount, list),
      shares.map((share_cents, i) => ({ user_id: `u${i}`, share_cents })));
  });
}

test('parts always add up, and none is a cent away from what it should be', () => {
  for (let amount = -250; amount <= 250; amount += 7) {
    for (const weights of [[1, 1], [2, 1], [33, 67], [1, 1, 1], [5, 3, 2], [1, 98, 1]]) {
      const got = cents(splitBy(amount, parts(...weights)));
      assert.equal(sum(got), amount);
      got.forEach((share, i) => assert.ok(
        Math.abs(share - (amount * weights[i]) / sum(weights)) < 1, `${amount} by ${weights}`));
    }
  }
});

test('equal weights divide as the equal split always did', () => {
  for (let amount = -40; amount <= 40; amount += 1) {
    assert.deepEqual(splitBy(amount, parts(4, 4, 4)), splitEqually(amount, people));
  }
});

test('an equal split is told from the odd cents it has', () => {
  assert.ok(areEqual([501, 500]));
  assert.ok(areEqual([-334, -334, -333]));
  assert.ok(areEqual([1234]));
  assert.ok(!areEqual([502, 500]));
  assert.ok(!areEqual([-700, -300]));
});

/* --- repetitions ---------------------------------------------------------- */

const everybody = new Set(people);

test('a repetition in equal parts is written as it always was', () => {
  assert.deepEqual(peopleOf(parts(50, 50)), { user_ids: ['ann', 'bob'] });
  assert.deepEqual(peopleOf(parts(1)), { user_ids: ['ann'] });
});

test('one in other parts names nobody to an app that would divide it equally', () => {
  assert.deepEqual(peopleOf(parts(7000, 3000)), { user_ids: [], split: parts(7, 3) });
});

test('an occurrence is divided as the repetition says', () => {
  const template = (over) => ({ amount_cents: 1000, ...over });
  assert.deepEqual(cents(occurrenceShares(template(peopleOf(parts(7, 3))), everybody)), [700, 300]);
  assert.deepEqual(cents(occurrenceShares(template({ user_ids: people }), everybody)), [334, 333, 333]);
});

test('the part of somebody removed goes to the others, in proportion', () => {
  const template = { amount_cents: 900, ...peopleOf(parts(5, 2, 1)) };
  assert.deepEqual(occurrenceShares(template, new Set(['bob', 'cat'])),
    [{ user_id: 'bob', share_cents: 600 }, { user_id: 'cat', share_cents: 300 }]);
  assert.equal(occurrenceShares(template, new Set()), null);
  assert.equal(occurrenceShares({ amount_cents: 900, user_ids: ['ann'] }, new Set()), null);
  assert.equal(occurrenceShares({ amount_cents: 900 }, everybody), null);
});

test('a weight that is no weight stops nothing', () => {
  // Nobody checks what is inside a template, and one that threw would keep every
  // other repetition from being registered.
  const template = { amount_cents: 900, split: [...parts(1), { user_id: 'bob', weight: 'x' }, { user_id: 'cat', weight: 0.5 }] };
  assert.deepEqual(occurrenceShares(template, everybody), [{ user_id: 'ann', share_cents: 900 }]);
});

/* --- as it is typed ------------------------------------------------------- */

test('a percentage is read to the second decimal, with either mark', () => {
  assert.equal(parsePercent('70'), 7000);
  assert.equal(parsePercent(' 33.33 % '), 3333);
  assert.equal(parsePercent('33,5'), 3350);
  assert.equal(parsePercent('1.'), 100);
  for (const text of ['', 'x', '-5', '33.333', '1/3', '%']) {
    assert.equal(parsePercent(text), null, text);
  }
  for (const hundredths of [7000, 3333, 3350, 5]) {
    assert.equal(parsePercent(formatPercentInput(hundredths)), hundredths);
  }
});

test('money is shown with its cents, and what is shown can be typed over', () => {
  assert.equal(formatPartInput('amounts', 6250), '62.50');
  assert.equal(formatPartInput('amounts', 4500), '45.00');
  assert.equal(formatPartInput('percent', 6250), '62.5');
  assert.deepEqual(pay(typing('amounts', { ann: formatPartInput('amounts', 123456) }), 200000, ['ann', 'bob']),
    [123456, 76544]);
});

const typing = (how, typed, weights = {}) => ({ how, typed, weights });
const pay = (split, size, who = people) => {
  const { parts: found, problem } = divide(split, who, size);
  assert.equal(problem, null);
  return cents(splitBy(size, found));
};
const wrong = (split, size, who = people) => {
  const { parts: found, problem } = divide(split, who, size);
  assert.equal(found, null);
  return problem;
};
const two = ['ann', 'bob'];

test('equal parts ask for nothing', () => {
  assert.deepEqual(pay(EQUALLY, 1000), [334, 333, 333]);
  assert.deepEqual(pay(EQUALLY, 1000, ['ann']), [1000]);
  // And say so before there is an amount.
  assert.deepEqual(divide(EQUALLY, two, null).parts, parts(1, 1));
});

test('whoever has no part typed gets what is left', () => {
  assert.deepEqual(pay(typing('amounts', { ann: '7' }), 1000, two), [700, 300]);
  assert.deepEqual(pay(typing('amounts', { bob: '7' }), 1000, two), [300, 700]);
  assert.deepEqual(pay(typing('percent', { ann: '70' }), 1000, two), [700, 300]);
  assert.deepEqual(pay(typing('amounts', { ann: '5' }), 1001), [500, 251, 250]);
  assert.deepEqual(pay(typing('percent', { ann: '50' }), 100000), [50000, 25000, 25000]);
});

test('what is left by a percentage is divided exactly, whatever is shown', () => {
  // Half of what 10.01% leaves, twice, although it shows 45% and 44.99%…
  const split = typing('percent', { ann: '10.01' });
  assert.deepEqual([...divide(split, people, 10000000).units.values()], [1001, 4500, 4499]);
  assert.deepEqual(pay(split, 10000000), [1001000, 4499500, 4499500]);
  // …and a third of it all is a third, although 33.33% is shown.
  assert.deepEqual(pay(typing('percent', {}), 30000000), [10000000, 10000000, 10000000]);
  assert.deepEqual([...divide(typing('percent', {}), people, 30000000).units.values()], [3334, 3333, 3333]);
});

test('fields nobody touched leave the parts equal, to the last cent', () => {
  // A repetition would otherwise go on giving somebody the odd cent of today.
  for (const how of ['amounts', 'percent']) {
    assert.deepEqual(peopleOf(divide(typing(how, {}), people, 1000).parts), { user_ids: people });
  }
});

test('parts can be sums, as the amount can', () => {
  assert.deepEqual(pay(typing('amounts', { ann: '2+3*2' }), 1000, two), [800, 200]);
});

test('each field stands for what is typed in it or for what is left', () => {
  const { units } = divide(typing('amounts', { ann: '5' }), people, 1001);
  assert.deepEqual([...units], [['ann', 500], ['bob', 251], ['cat', 250]]);
  assert.deepEqual([...divide(typing('percent', { bob: '12,5' }), two, null).units],
    [['ann', 8750], ['bob', 1250]]);
  // Nothing to divide yet, and nothing wrong either.
  assert.deepEqual(divide(typing('amounts', { ann: '5' }), two, null),
    { parts: null, units: new Map(), problem: null });
});

test('parts that do not make the whole say by how much', () => {
  assert.deepEqual(wrong(typing('amounts', { ann: '7', bob: '4' }), 1000, two), { why: 'over', by: 100 });
  assert.deepEqual(wrong(typing('amounts', { ann: '7', bob: '2.5' }), 1000, two), { why: 'under', by: 50 });
  assert.deepEqual(wrong(typing('amounts', { ann: '12' }), 1000), { why: 'over', by: 200 });
  assert.deepEqual(wrong(typing('percent', { ann: '70', bob: '29.5' }), 1000, two), { why: 'under', by: 50 });
});

test('somebody who pays nothing is not one of the people', () => {
  assert.deepEqual(wrong(typing('amounts', { ann: '10' }), 1000, two), { why: 'nothing', user_id: 'bob' });
  assert.deepEqual(wrong(typing('amounts', { bob: '0' }), 1000, two), { why: 'nothing', user_id: 'bob' });
  assert.deepEqual(wrong(typing('percent', { ann: '100' }), 1000), { why: 'nothing', user_id: 'bob' });
});

test('a part nobody can read is said to be one', () => {
  assert.deepEqual(wrong(typing('amounts', { bob: '3x' }), 1000, two), { why: 'unreadable', user_id: 'bob' });
  assert.deepEqual(wrong(typing('amounts', { bob: '-3' }), 1000, two), { why: 'unreadable', user_id: 'bob' });
  // Whether or not there is an amount yet.
  assert.deepEqual(wrong(typing('percent', { ann: '1/3' }), null, two), { why: 'unreadable', user_id: 'ann' });
});

test('spaces are no part, and somebody taken out has none', () => {
  assert.deepEqual(pay(typing('amounts', { ann: ' ' }), 1000, two), [500, 500]);
  assert.deepEqual(pay(typing('amounts', { ann: '7', cat: '9' }), 1000, two), [700, 300]);
});

/* --- an entry opened again ------------------------------------------------- */

const shares = (...sizes) => sizes.map((share_cents, i) => ({ user_id: people[i], share_cents }));

test('an equal split opens as one, and any other with its parts', () => {
  assert.equal(splitOf(shares(501, 500)), EQUALLY);
  assert.equal(splitOf(shares(1234)), EQUALLY);
  const split = splitOf(shares(700, 300));
  assert.equal(split.how, 'amounts');
  assert.deepEqual([...divide(split, two, 1000).units.values()], [700, 300]);
});

test('people are in the order of the household, whatever order they arrive in', () => {
  const household = people.map((id) => ({ id }));
  const arrived = [...shares(501, 500)].reverse();
  assert.deepEqual(peopleIn(arrived, household), ['ann', 'bob']);
  // The odd cent goes where it was: saving again changes nothing.
  assert.deepEqual(pay(splitOf(arrived), 1001, peopleIn(arrived, household)), [501, 500]);
  assert.deepEqual(peopleIn([{ user_id: 'gone' }, { user_id: 'bob' }], household), ['bob', 'gone']);
});

test('a refund opens with parts as they are typed', () => {
  const split = splitOf(shares(-700, -300));
  assert.deepEqual([...divide(split, two, 1000).units.values()], [700, 300]);
  assert.deepEqual(cents(splitBy(-2000, divide(split, two, 2000).parts)), [-1400, -600]);
});

test('parts nobody touches are saved to the cent, and follow the amount', () => {
  const split = splitOf(shares(1234, 5678, 91));
  assert.deepEqual(pay(split, 1234 + 5678 + 91), [1234, 5678, 91]);
  assert.deepEqual(pay(split, 2 * (1234 + 5678 + 91)), [2468, 11356, 182]);
});

test('touching one part leaves the others in proportion', () => {
  const split = { ...splitOf(shares(600, 300, 100)), typed: { ann: '2' } };
  assert.deepEqual(pay(split, 1000), [200, 600, 200]);
});

test('somebody added to it counts as much as the others on average', () => {
  assert.deepEqual(pay(splitOf(shares(600, 200)), 1200), [600, 200, 400]);
  // Taken out and put back, nobody has lost their part.
  assert.deepEqual(pay(splitOf(shares(600, 200)), 800, two), [600, 200]);
});

test('saying the parts another way does not change them', () => {
  const start = splitOf(shares(80000, 43456));
  const percent = saidAs(start, 'percent', two, 123456);
  assert.deepEqual([...divide(percent, two, 123456).units.values()], [6480, 3520]);
  assert.deepEqual(pay(percent, 123456, two), [80000, 43456]);
  const back = saidAs(percent, 'amounts', two, 123456);
  assert.deepEqual([...divide(back, two, 123456).units.values()], [80000, 43456]);
});

test('typed parts become the others when said another way', () => {
  const percent = saidAs(typing('amounts', { ann: '2.5' }), 'percent', two, 1000);
  assert.deepEqual(percent.typed, {});
  assert.deepEqual([...divide(percent, two, 1000).units.values()], [2500, 7500]);
  assert.equal(saidAs(percent, 'equal', two, 1000), EQUALLY);
});

test('parts that do not add up are given up when said another way', () => {
  const start = splitOf(shares(700, 300));
  const percent = saidAs({ ...start, typed: { ann: '99' } }, 'percent', two, 1000);
  assert.deepEqual([...divide(percent, two, 1000).units.values()], [7000, 3000]);
});

test('proportions are kept in the smallest numbers', () => {
  assert.deepEqual(simplest(parts(7000, 3000)), parts(7, 3));
  assert.deepEqual(simplest(parts(333, 333, 334)), parts(333, 333, 334));
  assert.deepEqual(simplest(parts(5)), parts(1));
  assert.deepEqual(simplest(parts(10, 0)), parts(1, 0));
});
