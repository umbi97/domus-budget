// An in-memory IndexedDB: the part of the API app/src/core/db.js uses, and the
// transaction rules it depends on.
//
// Those rules are the reason this is more than a Map. A read followed by a
// write is only safe because the browser runs overlapping readwrite
// transactions one after the other, and only stays in one transaction while
// nothing else is awaited in between. Both are reproduced here:
//
//   - a readwrite transaction waits for every earlier one sharing a store;
//   - a transaction left with no request to run commits on the next turn of the
//     event loop, and using it after that throws, as it does in a browser.
//
// Rows are cloned in and out, so a test cannot pass by sharing an object with
// the store.

class Request {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

export class FakeKeyRange {
  constructor(value) { this.value = value; }
  static only(value) { return new FakeKeyRange(value); }
  includes(value) { return value === this.value; }
}

const clone = (value) => (value === undefined ? undefined : structuredClone(value));

class Transaction {
  constructor(db, names, mode) {
    this.db = db;
    this.names = names;
    this.mode = mode;
    this.queue = [];
    this.done = false;
    this.oncomplete = null;
    this.onerror = null;
  }

  objectStore(name) {
    if (this.mode !== 'versionchange' && !this.names.includes(name)) {
      throw new Error(`store not in scope: ${name}`);
    }
    return new ObjectStore(this, this.db.stores.get(name));
  }

  enqueue(run) {
    if (this.done) {
      throw new DOMException('transaction has finished', 'TransactionInactiveError');
    }
    const request = new Request();
    this.queue.push({ request, run });
    return request;
  }

  // One request per turn of the event loop. Every promise continuation the
  // callback set off has run by the next turn, so an empty queue then means
  // the caller is finished with this transaction.
  step() {
    const next = this.queue.shift();
    if (!next) {
      this.done = true;
      this.oncomplete?.();
      this.db.settle(this);
      return;
    }
    next.request.result = next.run();
    next.request.onsuccess?.({ target: next.request });
    setImmediate(() => this.step());
  }
}

class ObjectStore {
  constructor(tx, data) {
    this.tx = tx;
    this.data = data;
    this.indexNames = { contains: (name) => data.indexes.has(name) };
  }

  createIndex(name, keyPath) { this.data.indexes.set(name, keyPath); }

  index(name) {
    if (!this.data.indexes.has(name)) throw new Error(`no index: ${name}`);
    return new Index(this, this.data.indexes.get(name));
  }

  write(run) {
    if (this.tx.mode === 'readonly') {
      throw new DOMException('read-only transaction', 'ReadOnlyError');
    }
    return this.tx.enqueue(run);
  }

  sorted() {
    return [...this.data.rows.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  }

  get(key) { return this.tx.enqueue(() => clone(this.data.rows.get(key))); }

  getAll() { return this.tx.enqueue(() => this.sorted().map(([, row]) => clone(row))); }

  getAllKeys() { return this.tx.enqueue(() => this.sorted().map(([key]) => key)); }

  put(row) {
    const copy = clone(row);
    return this.write(() => {
      this.data.rows.set(copy[this.data.keyPath], copy);
      return copy[this.data.keyPath];
    });
  }

  delete(key) { return this.write(() => { this.data.rows.delete(key); }); }
}

class Index {
  constructor(store, keyPath) {
    this.store = store;
    this.keyPath = keyPath;
  }

  matching(range) {
    return this.store.sorted().filter(([, row]) => range.includes(row[this.keyPath]));
  }

  getAll(range) {
    return this.store.tx.enqueue(() => this.matching(range).map(([, row]) => clone(row)));
  }

  openCursor(range) {
    const { store } = this;
    let keys = null;
    let position = 0;
    const read = () => {
      keys ??= this.matching(range).map(([key]) => key);
      if (position >= keys.length) return null;
      const key = keys[position];
      return {
        key,
        value: clone(store.data.rows.get(key)),
        delete: () => store.delete(key),
        continue: () => {
          position += 1;
          store.tx.enqueue(read).onsuccess = (event) => {
            request.result = event.target.result;
            request.onsuccess?.({ target: request });
          };
        },
      };
    };
    const request = store.tx.enqueue(read);
    return request;
  }
}

class Database {
  constructor() {
    this.version = 0;
    this.stores = new Map();
    this.live = [];
    this.objectStoreNames = { contains: (name) => this.stores.has(name) };
  }

  createObjectStore(name, { keyPath }) {
    this.stores.set(name, { keyPath, rows: new Map(), indexes: new Map() });
    return new ObjectStore({ mode: 'versionchange' }, this.stores.get(name));
  }

  transaction(names, mode = 'readonly') {
    const tx = new Transaction(this, [].concat(names), mode);
    this.live.push(tx);
    setImmediate(() => this.startReady());
    return tx;
  }

  startReady() {
    this.live.forEach((tx, i) => {
      if (tx.started) return;
      const blocked = this.live.slice(0, i).some((earlier) => (
        (tx.mode !== 'readonly' || earlier.mode !== 'readonly')
        && earlier.names.some((name) => tx.names.includes(name))
      ));
      if (blocked) return;
      tx.started = true;
      tx.step();
    });
  }

  settle(tx) {
    this.live.splice(this.live.indexOf(tx), 1);
    this.startReady();
  }
}

// One of these is one browser profile. Handing the same one to a second load
// of the app is what closing and reopening it looks like.
export class FakeIndexedDB {
  constructor() { this.database = null; }

  open(name, version) {
    const request = new Request();
    setImmediate(() => {
      this.database ??= new Database();
      const db = this.database;
      request.result = db;
      const done = () => request.onsuccess?.({ target: request });
      if (db.version >= version) {
        done();
        return;
      }
      const oldVersion = db.version;
      db.version = version;
      request.transaction = db.transaction([...db.stores.keys()], 'versionchange');
      request.transaction.oncomplete = done;
      request.onupgradeneeded?.({ oldVersion });
    });
    return request;
  }

  // The same profile as an earlier version of the app left it.
  goBackTo(version, { without = [] } = {}) {
    this.database.version = version;
    for (const name of without) this.database.stores.delete(name);
  }
}
