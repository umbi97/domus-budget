# Contributing

DOMUS is two programs. The server, in `server/`, is Python with FastAPI and
SQLite. The app, in `app/`, is TypeScript and React over an engine in plain
JavaScript, and is built into `webapp/`, which is what the server gives out.

```
pip install -r server/requirements.txt
python server/seed_demo.py          # a budget full of invented data
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

`seed_demo.py` prints an access code. Use that rather than your own budget:
nothing personal should ever end up in a screenshot or an issue.

To change the app, leave the server running and in another terminal:

```
cd app
npm install
npm run dev        # the app at http://localhost:5173, redrawn as you save
npm run build      # the types are checked, and webapp/ is written again
```

At `localhost:5173` the app asks for the address of a server: give it
`localhost:8321`. **What only exists in the build is tried at
`http://localhost:8321`**: the service worker, the content security policy and
opening the app offline. Not at the machine's LAN address: `localhost` is a
secure context and a bare `http://192.168.…` is not, so there is no service
worker there to try.

You will also want:

- **Node 22.15 or later** — for the build, the consistency checks and the
  JavaScript tests.
- **`pytest` and `httpx`** — for the Python tests: `pip install pytest httpx`.
  They stay out of `server/requirements.txt`, which is what a *user* installs.
- **Pillow**, only if you need to regenerate the icons with
  `python tools/make-icons.py`.

Code is not the only way to help: a bug report with clear steps is worth as
much, and if you would rather [buy a coffee](https://buymeacoffee.com/umbymoscaq),
that works too.

## The build

**Never edit `webapp/`. Change `app/`, run `npm run build`, and commit the two
together.**

`webapp/` is committed because a household runs DOMUS with Python alone: nobody
should need Node to keep a budget. CI builds it again and stops if the result
differs, on Linux and on Windows.

The build also writes `webapp/sw.js`, the service worker, from `app/build/sw.js`.
It caches the app as a *set*, filled atomically, and never refreshes one file at
a time: a new page beside an old script would not run at all. `SHELL` is the list
of what was built, and `CACHE` is named after its contents, so that a phone finds
out there is something new. `node tools/check-shell.mjs` and `node
tools/check-version.mjs origin/dev` verify both.

If two branches changed the app, merge `app/` and build again; there is nothing
to merge in `webapp/` by hand.

**A dependency has to earn its place.** Whatever is added is downloaded by every
phone and trusted with a household's accounts. There are two that ship, React and
the typefaces, and their licences are written to `webapp/licences.txt`.

## Text and translations

No user-visible string is written inline. Everything goes through `t()` from
`app/src/core/i18n.js`, with the text in `app/src/i18n/en.js` and
`app/src/i18n/it.js`. English is the reference catalogue.

- Catalogue entries are **plain text, never markup**. Where a string needs a
  link or emphasis, compose the elements on the screen. This is what makes it
  impossible for a translation to introduce HTML.
- Anything that varies with a number uses a plural entry
  (`{ one: …, other: … }`) and a `count` parameter, selected with
  `Intl.PluralRules`. Never write `item${n === 1 ? '' : 's'}`.
- Dates, numbers, percentages and money come from the helpers in
  `app/src/core/util.js`, which are built from the active locale. No hardcoded
  locale, no hardcoded currency symbol, no `.replace('.', ',')`.
- Category names are **data, not labels**: they are typed by users. They are
  never translated. Only the starting set is localised, in
  `app/public/taxonomy/<lang>.json`, and only at budget creation.

`node tools/check-i18n.mjs` verifies that every catalogue carries the same keys
as English, that plural entries agree, and that no text is written directly in
the code.

### Adding a language

1. Copy `app/src/i18n/en.js` to `app/src/i18n/<code>.js` and translate the
   values.
2. Copy `app/src/i18n/help.en.js` likewise, keeping the section `id`s identical.
3. Optionally add `app/public/taxonomy/<code>.json` for a starting category set;
   the server picks it up automatically.
4. Register the language in `LANGUAGES` and `CATALOGUES` in
   `app/src/core/i18n.js`, in `LOADERS` in `app/src/screens/Help.tsx`, and in the
   first lines of `app/public/boot.js`.
5. Build, and run the checks in `tools/`.

## Conventions

- **Code, schema, API and commit messages are English.** Only the catalogues
  carry other languages.
- Route names and record types are identifiers, not text: they stay English
  everywhere.
- The app has **no privileged surface**. Creating budgets and issuing or
  revoking codes lives only in `server/manage.py`. Please keep it that way — it
  is the reason nothing on a phone can give a budget away.
- `app/src/core/db.js` is the single point of IndexedDB access, and partitions
  every read by the active budget. Its `putLocal` refuses writes on a read-only
  budget: that guard, not the buttons a screen leaves out, is what makes the
  role real.
- **An entry says its category by id.** The names on it are a copy, there for
  apps from before 1.2 and for when the category is gone. Whatever renames a
  category changes that one row: the server brings the copies up to date without
  giving the entries a new time, so it never wins over somebody's correction.
  `server/filing.py` and `app/src/core/categories.js` apply the same rule, and
  `tests/filing-cases.json` tests both. Change all three together.
- **An amount is divided in one way.** `app/src/core/split.js` does it for the
  forms and the repetitions, and `server/split.py` for entries edited by apps from
  before 1.5, which know only equal parts. `tests/split-cases.json` tests both.
- **A payment from a notification is only a proposal.** `server/inbox.py` keeps the
  text for the phone it came from and never reads it; `app/src/core/notice.js` reads
  it, without knowing any bank; and only a person makes an entry of it. The id of the
  entry comes from what the payment is, so the same one cannot be added twice. The
  app and the server give a text the same id, as a payment can come from the file on
  the phone and from the server: `tests/notice-cases.json` tests both. Real
  notifications have names and card numbers in them: tests use invented ones.
- **How it looks is written down** in [DESIGN.md](DESIGN.md), with the reasons.
  Colours, sizes and spaces come from `app/src/styles/tokens.css`, in both themes;
  a value written into a component is one the other theme does not know about.

## Testing

```
node tools/check-shell.mjs               # SHELL matches what is on disk
node tools/check-version.mjs origin/dev  # CACHE moved, the version is the changelog's
node tools/check-i18n.mjs                # catalogues agree, no text left in the code
node --test "tests/js/*.test.mjs"        # syncing, recurrences, amounts, every figure
python -m pytest tests/python -q         # merging, validation, access, backups, quotes
```

All five run in CI, on Linux and on Windows, for every pull request. Run them
before opening one.

The tests cover the parts where being wrong is expensive and invisible: the
amount parser, the split of a shared expense, the month arithmetic
recurrences ride on, the average cost of a holding, and what `/api/sync`
accepts. They are not a substitute for opening the app — **anything touching the
interface still has to be driven in a real browser against a demo budget**, in
both languages.

### On an iPhone

DOMUS is used mostly on phones, and an iPhone does things no other browser shows.
Two more checks look at that. They run on GitHub for every pull request that
changes `webapp/`, `server/` or the checks themselves, and every Monday, because
a new iOS can break what nobody has touched. Nothing waits for them.

| Check | What it looks at | Takes |
|---|---|---|
| **Screen sizes**, `tests/sizes/` | every screen at twelve sizes in both languages, and with letters twice as large: anything past the edge, cut, printed over something else, or too small for a finger | 2 minutes |
| **iOS 27** and **iOS 26**, `tests/iphone/` | a simulated iPhone, once in Safari and once with DOMUS on its Home Screen: the back swipe, the keyboard, the notch, exports, an update that arrives while somebody is typing | 8 to 20 minutes |

**When one fails**, its page on GitHub says at the top, in a sentence for each
failure, what was expected and what happened. The pictures of that moment are at
the bottom of the same page, under *Artifacts*, for seven days: in Safari one can
show the page before, which the iPhone keeps on the glass for three seconds after
a back swipe. To see it on your own computer:

```
cd tests/sizes
npm ci && npx playwright install webkit
node --test sizes.test.mjs               # any computer; the pictures go in shots/

cd tests/iphone                          # only on a Mac with Xcode
npm ci
node simulator.mjs                       # makes the iPhone, and prints three lines to run
node --test safari.test.mjs              # then app.test.mjs, not both at once
```

Both start a server of their own with an invented budget. On Windows, where Python
answers to another name, set `PYTHON="py -3.11"` first. With `PICTURES=all` the
iPhone keeps a picture of every check, not only of those that fail.

- **A check that has failed is never run again on its own.** What is made again is
  only what the simulator loses: the start, a touch the page never felt, a swipe
  after which nothing at all happened. The log counts them near its end.
- **They start once the Mac is quiet.** A new iPhone keeps it busy for minutes, and
  a busy one misses swipes: that is what most false alarms were. If a check fails
  now and then, look first at how long the log says it took to be quiet.
- **A new check has to be seen failing.** `DOMUS_ROOT=/path/to/another/copy` tries
  another version: a check goes in once it fails on the one that had the fault and
  passes on this one.
- **`KNOWN`, in `sizes.test.mjs`, lists faults that are there and wait.** Whoever
  repairs one takes it off the list.

A simulator is not a phone. It does not show how quick DOMUS is, it does not have
the suggestions of the real keyboard, and at least one fault of the real one, a
field left behind the keyboard, does not happen on it. Before a release that
changes windows, touches or the keyboard, try DOMUS on a real iPhone as well.

### What goes where

**Whatever can be wrong goes in `app/src/core/`**, which has no interface in it:
money, dates, filters, who may do what. The tests import it, and they do. A figure
worked out inside a component is a figure nothing can check.

**A screen never reads the database.** It draws what `useReplica()` gives it, the
whole budget in memory, and writes through `save` and `put` in
`app/src/state/replica.ts`, which store the row, ask for a sync and show the
result. That is what keeps two parts of a screen from disagreeing.

If you change anything touching amounts, check both separator spellings by hand
as well: `1,234.56` and `1.234,56` must produce the same stored value.

**Anything that decides which version of an entry survives needs a test with two
devices in it.** `tests/js/household.mjs` runs the real `db.js`, `sync.js` and
`recurring.js` once per device, over an in-memory IndexedDB and a small stand-in
for the server; `tests/python/test_sync_merge.py` holds the real server to the
same rules. Three of those rules are easy to break without noticing:

- `putLocal` stamps an edit later than the version it replaces, whatever the
  device's clock says. Nothing else may write `updated_at` on a person's edit.
- A row the app generates by itself goes through `putGenerated`, which stamps it
  to lose to every edit. Stamped with the current time, a phone opened after
  weeks would undo what the household did in the meantime.
- `last_seq` means something only within one **generation** of a budget file. When
  a backup is put back the file gets a new one, and that is what makes every
  device send back what the backup did not have. Whatever replaces a budget file
  has to call `new_generation`, or entries stay on the phones marked as sent.

## Changing the database

Every household has files written by some earlier version, so a table is never
edited where it is defined. In `server/db.py`, add a function to the end of
`MIGRATIONS` that brings a file from the version before to the new one, and leave
the ones above it alone: `SCHEMA_VERSION` follows by itself. A file is upgraded on
its first sync, in one transaction, and by `manage.py upgrade` and `restore`.

Test it with a file that has entries in it, from the version before: see
`tests/python/test_db.py`. Then think of the phones, which are updated days after
the server. Apps from 1.0 on let a kind of row they do not know go by. Older ones stop at it,
so a new table also goes in `UNKNOWN_BEFORE_1_0`, in `server/sync.py`.

On the device, `app/src/core/db.js` has a version of its own, `DB_VERSION`. A device
that gains a table there has to ask the server for everything once more, which
`forgetGenerations` sees to. Raise it only when there is no other way: an earlier
app cannot open the database any more, so a household that goes back to one finds
it blank, and that has to be in the changelog.

## Releasing

1. Write what changed at the top of `CHANGELOG.md`, for the people who use it
   rather than for whoever wrote it, under a new version and date.
2. Set the same version in `APP_VERSION`, in `app/src/core/config.js`, and build.
   `check-version` refuses a version that is not the changelog's.
3. Merge `dev` into `main`, then tag that merge: `git tag -a v1.0.0 -m "1.0.0"`
   and `git push origin v1.0.0`.

The checks on the iPhone say that a screen works and that nothing on it is cut.
Whether it shows things well still takes a pair of eyes.
