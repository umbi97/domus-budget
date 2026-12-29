// The active budget as one file, to use the numbers elsewhere. Not a backup:
// the one that can be put back is made on the server (manage.py backup).

import { activeBudget, getAll, TABLES } from './db.js';
import { nowIso } from './util.js';

export async function exportBudget() {
  const dump = { exported_at: nowIso(), budget: (await activeBudget()).name };
  for (const table of TABLES) {
    // budget_id is this device's own way of telling its budgets apart, and
    // means nothing anywhere else.
    dump[table] = (await getAll(table)).map(({ budget_id, ...row }) => row);
  }
  return dump;
}
