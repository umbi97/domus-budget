# Changelog

What changes from one release to the next, for whoever runs a DOMUS server and
for the people using it. The version is in the app under *Settings → About
DOMUS*.

Numbers follow one rule: the last one moves for fixes, the middle one for
something new, and the first one when updating needs more than the three steps in
the [installation guide](docs/INSTALL.md#updating).

## 1.0.0 (2026-12-29)

The first numbered release. This is what changed since the code was published in
July 2026.

### Updating to this version

The three steps in the [installation guide](docs/INSTALL.md#updating) are
enough, and nobody has to enter a code again.

- Phones and computers can be updated one at a time. One that still runs the
  older app keeps syncing everything it knows about, and receives the rest once
  it is updated.
- If you had been copying the `data/` folder as your backup, replace that with
  the new command: a copy made that way while the server runs can be incomplete.

### New

- **Investments.** Funds, shares, savings accounts, property: what each one cost,
  what it is worth and what it has earned. Prices are typed in, or looked up by
  your own server if you
  [turn that on](docs/INSTALL.md#price-quotes-for-investments-optional-off).
- **Backups that can be put back.** `python manage.py backup` writes everything
  into one file and `restore` puts it back, both with the server running.
  Entries made after the backup return from the devices that have them. See
  [Backup](docs/INSTALL.md#backup).
- **A list of refused entries.** One the server cannot accept, such as an invoice
  number already taken, is listed with the reason until somebody corrects it,
  sends it again or discards it.
- **The version of the app** is shown in *Settings → About DOMUS*.

### Entries that were lost or overwritten

- An entry corrected while a sync was running went back to what it was before.
- Rent, subscriptions and the like, when a phone recorded them late, undid
  corrections, brought deleted entries back and marked paid invoices as unpaid.
- Two phones whose clocks disagreed could each keep a different version of the
  same entry, both saying they were in sync.
- One entry the server could not read stopped everything else on that device
  from being sent.
- After the server's data was replaced with an older copy, entries made since
  stayed on the phones, marked as sent, and never went back.
- Two people who swapped or reused an invoice number between two syncs could
  have both invoices refused.

### Figures that were wrong

- The balance line drew a month in deficit as zero.
- Charts by month set a few days beside whole months, and "last year" had
  thirteen of them.
- Income by category left out invoices and contracts, so it did not add up to
  the total above it.

### Smaller things

- Dates are written the way the browser's own region writes them. English was
  always shown with the month first, whatever the region.
- An entry whose category was renamed or deleted can be opened and corrected.
- A sync no longer clears what somebody is typing.
- A code for a different budget is recognised, and the app asks what to do with
  it instead of mixing the two.
- An update could install files the browser had kept from the version before.
  It now always downloads them.

### For whoever looks after the server

- Budget files carry a version number, and are brought up to date the first time
  a device syncs. A file written by a newer DOMUS is refused rather than
  damaged.
- `python manage.py create "Home" --empty` makes a budget without the starting
  categories, to be filled from a phone when the server is gone and there is no
  backup.
