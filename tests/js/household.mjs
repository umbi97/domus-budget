// Several devices and the server they share, in one process.
//
// The sync code cannot be tested from one side: every way it can lose an entry
// takes two devices, or a device and a reply that arrives at the wrong moment.
// So this runs the real modules of the app once per device, each with its own
// database, against a server small enough to read in one go.
//
//   const server = newServer();
//   const phone = await newDevice(server, 'phone');
//   await phone.db.putLocal('users', {...});
//   await phone.sync.syncNow();
//
// The server here only stands in for server/sync.py, whose own rules are tested
// in tests/python. What it reproduces is the merge: newest (updated_at,
// device_id) wins, a device whose edit lost is sent the row that won, one that
// knew another generation of the file is sent everything, and what is filed
// under a category follows it when it changes.

import './setup.mjs';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';
import { placedRow, placer } from '../../app/src/core/categories.js';
import { FakeIndexedDB, FakeKeyRange } from './fake-indexeddb.mjs';

globalThis.IDBKeyRange = FakeKeyRange;

// The modules keep state at module level (the open database, the sync in
// flight), as they should: a page is one device. Loading them again under
// another query string gives another page. The query has to follow the imports
// inside them, or two "devices" would share the copy underneath.
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    const page = context.parentURL
      && new URL(context.parentURL).searchParams.get('page');
    if (!page || !resolved.url.includes('/app/src/')) return resolved;
    return { ...resolved, url: `${resolved.url}?page=${page}` };
  },
});

const load = (name, page) => import(`../../app/src/core/${name}.js?page=${page}`);

let pages = 0;
const servers = new Map();

globalThis.fetch = async (url, init) => {
  const { host } = new URL(url);
  return servers.get(host).handle(JSON.parse(init.body));
};

// A row as a server from before 1.2 keeps it: without the ids of categories.
const withoutIds = ({ parts, category_id, subcategory_id, ...row }) => (row.template
  ? { ...row, template: withoutIds(row.template) } : row);

const reply = (body, status = 200) => ({
  ok: status < 400, status, json: async () => structuredClone(body),
});

export function newServer(fileName = 'g') {
  const host = `server-${servers.size + 1}.test`;
  let rows = new Map();
  let seq = 0;
  let generation = `${fileName}1`;

  const server = {
    url: `http://${host}`,
    online: true,
    requests: [],
    // Awaited once the request is on its way and before anything is applied:
    // where a test makes something happen on the device mid-sync.
    onRequest: null,
    // Called with each incoming row; a string refuses it with that reason.
    refuse: () => null,

    row: (table, id) => rows.get(`${table}/${id}`)?.row,

    // What manage.py does. A backup is a copy of the file, and putting it back
    // starts a new generation.
    backup: () => ({ rows: new Map(rows), seq }),
    restore(copy) {
      rows = new Map(copy.rows);
      seq = copy.seq;
      generation = `${generation}+`;
    },
    // Before 1.0 a server neither read nor sent a generation.
    speaksOfGenerations: true,
    // Before 1.2 it had no ids for categories. update() gives them to what it
    // has, as the first start of the new version does.
    filesById: true,
    update() {
      server.filesById = true;
      for (const { table, row } of rows.values()) {
        if (table === 'categories') row.parts = server.parts(row);
      }
      for (const entry of rows.values()) entry.row = server.placed(entry.table, entry.row);
    },
    parts(row) {
      const names = row.subcategories;
      if (row.parts?.map((one) => one.name).join('\n') === names.join('\n')) return row.parts;
      const known = server.row('categories', row.id)?.parts ?? [];
      return names.map((name) => (
        known.find((one) => one.name === name) ?? { id: `${row.id}:${name}`, name }));
    },
    placed: (table, row) => placedRow(table, row, placer(
      [...rows.values()].filter((one) => one.table === 'categories' && !one.row.deleted)
        .map((one) => one.row))),

    // A version that reached the server from somewhere else.
    store(table, row) {
      const write = (as, one) => {
        seq += 1;
        rows.set(`${as}/${one.id}`, { table: as, row: { ...one, server_seq: seq } });
      };
      if (!server.filesById) return write(table, withoutIds(row));
      if (table !== 'categories') return write(table, server.placed(table, row));
      write(table, row.deleted ? row : { ...row, parts: server.parts(row) });
      // What is under it is no newer for that, only sent again.
      for (const entry of [...rows.values()]) {
        const placed = server.placed(entry.table, entry.row);
        if (placed !== entry.row) write(entry.table, placed);
      }
      return undefined;
    },

    async handle(request) {
      server.requests.push(request);
      await server.onRequest?.(request);
      if (!server.online) throw new TypeError('network down');
      const outdated = new Set();
      const results = request.changes.map(({ table, row }) => {
        const result = { table, id: row.id };
        const reason = server.refuse(row, table);
        if (reason) return { ...result, status: 'rejected', reason };
        const stored = server.row(table, row.id);
        const version = (r) => `${r.updated_at} ${r.device_id || ''}`;
        if (stored && version(row) <= version(stored)) {
          outdated.add(`${table}/${row.id}`);
          return { ...result, status: 'stale' };
        }
        server.store(table, row);
        return { ...result, status: 'applied' };
      });
      const told = {
        ...(server.speaksOfGenerations && { generation }),
        ...(server.filesById && { format: 2 }),
      };
      const since = told.generation && request.generation !== generation
        ? 0 : request.last_seq;
      const changes = [...rows].filter(([key, entry]) => (
        entry.row.server_seq > since || outdated.has(key)
      )).map(([, entry]) => entry);
      return reply({ new_seq: seq, ...told, results, changes });
    },
  };
  servers.set(host, server);
  return server;
}

export async function newDevice(server, name, { role = 'editor' } = {}) {
  const profile = new FakeIndexedDB();
  const device = {
    profile,
    // Closes the app and opens it again: same database, everything else new.
    async reopen() {
      pages += 1;
      const page = `${name}-${pages}`;
      globalThis.indexedDB = profile;
      device.db = await load('db', page);
      // db.js opens its database on first use and keeps it: do that now, while
      // the global still points at this device's profile.
      device.budget = await device.db.activeBudget();
      device.sync = await load('sync', page);
      device.recurring = await load('recurring', page);
      device.replica = await load('replica', page);
      device.exports = await load('export', page);
      device.states = [];
      device.sync.syncEvents.addEventListener('state', (event) => {
        device.states.push(event.detail);
      });
      return device;
    },
    // The state the pill settles on. It is announced after a look at the
    // database, hence the turns of the event loop.
    async state() {
      await settle();
      return device.states.at(-1);
    },
  };
  await device.reopen();
  await device.db.addBudget({
    remote_uid: 'budget', remote_id: 'home', name: 'Home',
    base_url: server.url, token: name, role,
  });
  return device.reopen();
}

export async function settle(turns = 200) {
  for (let i = 0; i < turns; i += 1) await new Promise(setImmediate);
}

// Date only: the fake database runs on setImmediate, and holding real timers
// back would stop it. Every device reads the same clock, so a phone that is ten
// minutes behind is one that acts while the clock is set ten minutes back.
export function setClock(iso) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: new Date(iso) });
}
