// The modules of the app are written for a browser and read two globals at import
// time: localStorage (the language and currency preferences) and navigator
// (the locale to fall back on). Node has neither in the shape they expect, so
// import this first — `node --test` loads files in order, and every test file
// imports it before the module under test.
//
// Nothing here is a mock of behaviour under test: the preferences are left
// empty on purpose, so the modules take exactly the defaults a first-run
// English device would.

const store = new Map();

globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

// Node 21+ defines a read-only `navigator`, so replace the property rather
// than assigning to it.
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'en-GB', languages: ['en-GB'] },
  configurable: true,
  writable: true,
});

export { store as prefs };
