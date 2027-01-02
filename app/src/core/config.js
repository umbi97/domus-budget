// App identity, in one place.
//
// Two other spellings have to agree and cannot import this file, so change
// them together:
//   - APP_ID in server/main.py, returned by /api/health
//   - the CACHE prefix in app/build/sw.js
//
// APP_ID is a protocol constant, not a label: the pairing screen compares it
// with /api/health so it can say "that address is not this app" instead of
// "wrong code". APP_NAME is display text and never travels over the wire.
//
// APP_ID also names the IndexedDB database (see db.js). Changing it does not
// migrate the old one: every device is unpaired and re-syncs from scratch.

export const APP_ID = 'domus';
export const APP_NAME = 'DOMUS';

// The release, as CHANGELOG.md names it. Shown in Settings: a phone runs the
// version it last downloaded, and this is how somebody can tell which.
export const APP_VERSION = '1.11.0';

// Where this build points for its source and for supporting the author. A fork
// running on someone else's server changes them here — or empties SUPPORT_URL,
// which drops the button and leaves the rest of the About card standing.
// Neither is fetched: they are only ever the href of a link the user clicks.
export const REPO_URL = 'https://github.com/umbi97/domus-budget';
export const SUPPORT_URL = 'https://buymeacoffee.com/umbymoscaq';
