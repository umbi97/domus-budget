# Contributing

There is no build step, no bundler, and no frontend dependencies. Edit a file
under `webapp/`, reload, and that is the whole loop. The server is Python with
FastAPI and SQLite; `pip install -r server/requirements.txt` is the only setup.

```
python server/seed_demo.py          # a budget full of invented data
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

`seed_demo.py` prints an access code. Use that rather than your own budget:
nothing personal should ever end up in a screenshot or an issue.

**Develop against `http://localhost:8321`, not the machine's LAN address.**
`localhost` is a secure context and a bare `http://192.168.…` is not, so the
service worker only registers on the former — on the LAN address there is no
offline shell to test, and no cache to get wrong.

You will also want:

- **Node 22.15 or later** — for the consistency checks and the JavaScript tests.
  Nothing is installed; they use only what ships with Node.
- **`pytest` and `httpx`** — for the Python tests: `pip install pytest httpx`.
  They stay out of `server/requirements.txt`, which is what a *user* installs.
- **Pillow**, only if you need to regenerate the icons with
  `python tools/make-icons.py`.

Code is not the only way to help: a bug report with clear steps is worth as
much, and if you would rather [buy a coffee](https://buymeacoffee.com/umbymoscaq),
that works too.

## The one rule

**Any change under `webapp/` must bump `CACHE` in `webapp/sw.js`, and any new
file must be added to `SHELL`.**

This is not a convention, it is how the app avoids breaking. The service worker
caches the shell as a *set*, filled atomically, and never refreshes one file at
a time — because the shell is a graph of ES modules, and a cache holding a new
module next to an old one does not degrade gracefully. It fails to link, and
nothing runs at all. A changed file that keeps the old `CACHE` name simply
never reaches devices.

`node tools/check-shell.mjs` verifies `SHELL` against what is on disk, and
`node tools/check-version.mjs origin/dev` that `CACHE` moved if anything in
`webapp/` did. If somebody else's change was merged first with the same new name,
take the next one. Both run in CI. Run them before opening a pull request.

## Text and translations

No user-visible string is written inline. Everything goes through `t()` from
`webapp/js/i18n.js`, with the text in `webapp/i18n/en.js` and
`webapp/i18n/it.js`. English is the reference catalogue.

- Catalogue entries are **plain text, never markup**. Where a string needs a
  link or emphasis, compose the nodes in the view. This is what makes it
  impossible for a translation to introduce HTML.
- Anything that varies with a number uses a plural entry
  (`{ one: …, other: … }`) and a `count` parameter, selected with
  `Intl.PluralRules`. Never write `item${n === 1 ? '' : 's'}`.
- Dates, numbers, percentages and money come from the helpers in
  `webapp/js/util.js`, which are built from the active locale. No hardcoded
  locale, no hardcoded currency symbol, no `.replace('.', ',')`.
- Category names are **data, not labels**: they are typed by users and stored
  inside every entry. They are never translated. Only the starting set is
  localised, in `webapp/taxonomy/<lang>.json`, and only at budget creation.

`node tools/check-i18n.mjs` verifies that every catalogue carries the same keys
as English, that plural entries agree, and that no text is written directly in
the code.

### Adding a language

1. Copy `webapp/i18n/en.js` to `webapp/i18n/<code>.js` and translate the
   values.
2. Copy `webapp/i18n/help.en.js` likewise, keeping the section `id`s identical.
3. Optionally add `webapp/taxonomy/<code>.json` for a starting category set;
   the server picks it up automatically.
4. Register the language in `LANGUAGES` and `CATALOGUES` in
   `webapp/js/i18n.js`, and in `LOADERS` in `webapp/js/views/help.js`.
5. Add every new file to `SHELL` and bump `CACHE`.
6. Run the checks in `tools/`.

## Conventions

- **Code, schema, API and commit messages are English.** Only the catalogues
  carry other languages.
- Route names and record types are identifiers, not text: they stay English
  everywhere.
- The app has **no privileged surface**. Creating budgets and issuing or
  revoking codes lives only in `server/manage.py`. Please keep it that way — it
  is the reason nothing on a phone can give a budget away.
- `webapp/js/db.js` is the single point of IndexedDB access, and partitions
  every read by the active budget. Its `putLocal` refuses writes on a read-only
  budget: that guard, not view-level gating, is what makes the role real.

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
amount parser, the equal split of a shared expense, the month arithmetic
recurrences ride on, the average cost of a holding, and what `/api/sync`
accepts. They are not a substitute for opening the app — **anything touching the
interface still has to be driven in a real browser against a demo budget**, in
both languages.

**Money arithmetic goes in a module with no DOM in it.** `formula.js`,
`units.js`, `portfolio.js` and `flows.js` are that shape on purpose: they can be
imported by `node --test`, and they are. A figure worked out inside a view is a
figure nothing can check.

**A screen is drawn through `draw()`** (`js/draw.js`), which hands the view a
`redraw` to call. A view that empties its own container and fills it again will
sooner or later show its contents twice, because two drawings can overlap.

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
the server. A row they cannot store must not be sent to them, as `NEW_IN_1_0` does
in `server/sync.py`.

On the device, `webapp/js/db.js` has a version of its own, `DB_VERSION`. A device
that gains a table there has to ask the server for everything once more, which
`forgetGenerations` sees to.

## Releasing

1. Write what changed at the top of `CHANGELOG.md`, for the people who use it
   rather than for whoever wrote it, under a new version and date.
2. Set the same version in `APP_VERSION`, in `webapp/js/config.js`, and bump
   `CACHE`. `check-version` refuses a version that is not the changelog's.
3. Merge `dev` into `main`, then tag that merge: `git tag -a v1.0.0 -m "1.0.0"`
   and `git push origin v1.0.0`.

There are no tests for the views, and adding a DOM harness would mean adding
the first frontend dependency this project has. That trade has not been worth
making so far.
