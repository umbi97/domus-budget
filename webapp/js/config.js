// App identity, in one place.
//
// PLACEHOLDER NAME: pick the real one before publishing. Two other spellings
// have to agree and cannot import this file, so change them together:
//   - APP_ID in server/main.py, returned by /api/health
//   - the CACHE prefix in webapp/sw.js
//
// APP_ID is a protocol constant, not a label: the pairing screen compares it
// with /api/health so it can say "that address is not this app" instead of
// "wrong code". APP_NAME is display text and never travels over the wire.

export const APP_ID = 'household-ledger';
export const APP_NAME = 'Household Ledger';
