// An expense, an income or a refund.
//
// A refund is money back for something that was spent, so it lowers the expenses
// of its category and is no income. It is stored as an expense below zero, and
// that does all the work: everything that adds amounts up takes it off by
// itself, on versions of the app and of the server that never heard of refunds
// as well. A direction of its own would have been refused by those.

/**
 * What the row is called on screen.
 * @param {{ direction?: 'income' | 'expense', amount_cents: number }} row
 * @returns {'income' | 'expense' | 'refund'}
 */
export const kindOf = ({ direction, amount_cents }) => (
  direction === 'expense' && amount_cents < 0 ? 'refund' : direction);

/** The amount as it was typed, and as it is read: a refund *of* 30.00. */
export const sizeOf = ({ amount_cents }) => Math.abs(amount_cents);

/**
 * What is stored for a kind and the amount typed, which is never below zero.
 * @param {'income' | 'expense' | 'refund'} kind
 * @param {number} cents
 * @returns {{ direction: 'income' | 'expense', amount_cents: number }}
 */
export const stored = (kind, cents) => ({
  direction: kind === 'income' ? 'income' : 'expense',
  amount_cents: kind === 'refund' ? -cents : cents,
});
