// A DOMUS server for the tests that open the app: the real one, with an
// invented budget, in a folder of its own that nobody else uses.
//
// DOMUS_ROOT is another copy of DOMUS to test in place of this one: that is how
// a test is shown to fail on the version that had the fault.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.DOMUS_ROOT ?? fileURLToPath(new URL('../', import.meta.url));
// On Windows it can be "py -3.11".
const [PYTHON, ...FIRST] = (process.env.PYTHON ?? 'python').split(' ');
const CODE = /[A-Z2-9]{4}-[A-Z2-9]{4}/;

// The demo is written around today. With `today` it is written around that day
// instead, so that the same version always shows the same figures.
const on = (today) => `
import datetime, runpy, sys
class Day(datetime.date):
    today = classmethod(lambda cls: cls.fromisoformat("${today}"))
datetime.date = Day
sys.argv = ["seed_demo.py"]
sys.path.insert(0, ".")
runpy.run_path("seed_demo.py", run_name="__main__")`;

// Not 8321, where a household's own DOMUS may be running on the same computer.
export async function startServer({ port = Number(process.env.PORT ?? 8390), today = null } = {}) {
  const health = () => fetch(`http://127.0.0.1:${port}/api/health`).then((reply) => reply.ok, () => false);
  if (await health()) throw new Error(`something else already answers on port ${port}`);

  // A copy, so that a test can change what is served.
  const home = mkdtempSync(join(tmpdir(), 'domus-test-'));
  for (const part of ['server', 'webapp']) cpSync(join(ROOT, part), join(home, part), { recursive: true });
  const cwd = join(home, 'server');
  const env = { ...process.env, BUDGET_DATA_DIR: join(home, 'data'), PYTHONIOENCODING: 'utf-8' };
  const python = (...args) => execFileSync(PYTHON, [...FIRST, ...args], { cwd, env, encoding: 'utf8' });

  python(...(today ? ['-c', on(today)] : ['seed_demo.py']));
  const running = spawn(PYTHON, [...FIRST, '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'warning'],
    { cwd, env, stdio: 'inherit' });
  let updates = 0;

  for (let tries = 0; ; tries += 1) {
    if (await health()) break;
    if (tries > 100) throw new Error('the server did not start');
    await new Promise((done) => setTimeout(done, 200));
  }

  return {
    address: `localhost:${port}`,
    /** An access code for one more device. */
    code: (label) => python('manage.py', 'add-code', 'demo', '--label', label, '--role', 'editor').match(CODE)[0],
    /** Puts another version in the place of this one, and says the name phones will keep it under. */
    update: () => {
      const file = join(home, 'webapp', 'sw.js'); const name = `domus-test${updates += 1}`;
      const before = readFileSync(file, 'utf8'); const now = before.replace(/const CACHE = '[^']+'/, `const CACHE = '${name}'`);
      if (now === before) throw new Error('sw.js does not say its version where it did');
      writeFileSync(file, now);
      return name;
    },
    stop: () => running.kill(),
  };
}
