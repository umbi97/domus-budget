// Client side of the optional price lookup.
//
// One call, to the budget's own server, which asks the provider on its behalf —
// so this device never contacts anybody but the server its owner runs. The
// server refuses with 501 unless an administrator enabled it, which is the
// normal answer and not an error to apologise for.
//
// What comes back is only a suggestion. The caller turns a price into an
// ordinary `valuations` row, which syncs like every other row, so the portfolio
// keeps working with the feature off, the provider down or no network at all.
//
// The path has to stay under /api/ — sw.js never caches those, and anything
// outside would be stored as an opaque response and served stale for ever.

import { activeBudget } from './db.js';
import { getCurrency } from './i18n.js';

export const DISABLED = 'disabled';
export const UNREACHABLE = 'unreachable';

export class QuotesError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind;
  }
}

/**
 * Prices for `symbols`, as {symbol: { microCents, currency } | null}.
 *
 * A symbol the provider does not know comes back null: that is an answer, and
 * the one asset it concerns is the only thing it affects.
 *
 * The budget's currency is sent along, for the providers that can quote in any.
 * Most cannot — a share is quoted in the currency of its exchange — so what
 * comes back says which one it is. `currency` is null when the server did not
 * say, which is what one from before this version does.
 */
export async function fetchQuotes(symbols) {
  const budget = await activeBudget();
  if (!budget || !budget.token) throw new QuotesError(DISABLED);
  const url = new URL('/api/quotes', budget.base_url);
  url.searchParams.set('symbols', symbols.join(','));
  url.searchParams.set('currency', getCurrency());

  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${budget.token}` },
      cache: 'no-store',
    });
  } catch {
    throw new QuotesError(UNREACHABLE);
  }
  // 501 is "this server does not do that", which is the default state.
  if (response.status === 501) throw new QuotesError(DISABLED);
  if (!response.ok) throw new QuotesError(UNREACHABLE);
  const payload = await response.json();
  const currencies = payload.currencies || {};
  return Object.fromEntries(Object.entries(payload.prices || {}).map(
    ([symbol, microCents]) => [symbol, microCents == null ? null
      : { microCents, currency: currencies[symbol] || null }],
  ));
}

/**
 * What can be done with one of them. `sure`: it is in the budget's currency.
 * `foreign`: it is not, and saving it would count so many dollars as so many
 * euro. `unsure`: nobody said, so it is for the person looking at it to say.
 */
export function offerOf(quote, currency) {
  if (!quote) return 'none';
  if (!quote.currency) return 'unsure';
  return quote.currency === currency ? 'sure' : 'foreign';
}
