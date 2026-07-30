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

## The one rule

**Any change under `webapp/` must bump `CACHE` in `webapp/sw.js`, and any new
file must be added to `SHELL`.**

This is not a convention, it is how the app avoids breaking. The service worker
caches the shell as a *set*, filled atomically, and never refreshes one file at
a time — because the shell is a graph of ES modules, and a cache holding a new
module next to an old one does not degrade gracefully. It fails to link, and
nothing runs at all. A changed file that keeps the old `CACHE` name simply
never reaches devices.

`node tools/check-shell.mjs` verifies `SHELL` against what is on disk. Run it
before opening a pull request.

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
as English and that plural entries agree.

### Adding a language

1. Copy `webapp/i18n/en.js` to `webapp/i18n/<code>.js` and translate the
   values.
2. Copy `webapp/i18n/help.en.js` likewise, keeping the section `id`s identical.
3. Optionally add `webapp/taxonomy/<code>.json` for a starting category set;
   the server picks it up automatically.
4. Register the language in `LANGUAGES` and `CATALOGUES` in
   `webapp/js/i18n.js`, and in `LOADERS` in `webapp/js/views/help.js`.
5. Add every new file to `SHELL` and bump `CACHE`.
6. Run both checks in `tools/`.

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

There is no automated test suite. Changes are verified by driving the app in a
real browser against a demo budget. If you change anything touching amounts,
check both languages and both separator spellings — `1,234.56` and `1.234,56`
must produce the same stored value.
