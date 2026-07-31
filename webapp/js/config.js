// App identity, in one place.
//
// Two other spellings have to agree and cannot import this file, so change
// them together:
//   - APP_ID in server/main.py, returned by /api/health
//   - the CACHE prefix in webapp/sw.js
//
// APP_ID is a protocol constant, not a label: the pairing screen compares it
// with /api/health so it can say "that address is not this app" instead of
// "wrong code". APP_NAME is display text and never travels over the wire.
//
// APP_ID also names the IndexedDB database (see db.js). Changing it does not
// migrate the old one: every device is unpaired and re-syncs from scratch.

export const APP_ID = 'domus';
export const APP_NAME = 'DOMUS';
