<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/domus-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/domus-logo.png">
    <img src="docs/brand/domus-logo.png" width="340"
         alt="DOMUS — your home budget, under your roof.">
  </picture>
</p>

# DOMUS — self-hosted household budget, offline-first

*[Leggi in italiano](README.it.md)*

**A self-hosted household budget that runs on your own computer and works
offline.** No account with anyone, no subscription, no data on somebody else's
server. It installs on every phone like an ordinary app and keeps working with
no network at all: devices catch up by themselves when they are back on the
home Wi‑Fi.

Income and expenses, invoices and contracts, with statistics — shared across a
household, with per-person shares.

Available in English and Italian, switchable in Settings.

<p align="center">
  <img src="docs/screenshots/add.png" alt="The entry screen — recording a household expense offline" width="240">
  <img src="docs/screenshots/movements.png" alt="The ledger — income and expenses, day by day, with their totals" width="240">
  <img src="docs/screenshots/stats.png" alt="Statistics — monthly targets, and household income and spending by month" width="240">
</p>
<p align="center">
  <img src="docs/screenshots/settings.png" alt="Settings — the household's categories, on this device and on the others" width="240">
  <img src="docs/screenshots/help.png" alt="The built-in guide, the user manual, which works offline" width="240">
</p>

## Why this rather than any budgeting app

- **Your money stays your business.** One SQLite file on a machine you own: no
  sign-up with a provider, no telemetry, no bank account linked. Getting in
  needs an access code, but it is a code you generate yourself and can revoke
  whenever you like. And no gamification: no badges, no streaks, no
  notifications chasing you.
- **Several budgets, separate permissions.** One server can host separate
  budgets — your own, an elderly parent's — each with its own codes. A code
  grants either editing or read-only access; without one there is no way in. A
  phone can follow several budgets, even on different servers, and switches
  between them from the header.
- **Offline is the normal case, not a failure.** Every device holds a complete
  copy of the data: you can record the shopping at the till with no signal, and
  syncing happens by itself when you get home. This one needs the app served
  over **HTTPS** — browsers only let a site install itself for offline use on a
  secure address, and a plain `http://192.168.…` is not one.
  [Tailscale](docs/INSTALL.md#access-from-outside-the-house) gives you a real
  certificate in about ten minutes; the install guide walks through it.
- **Built for a household, not one person.** An expense can belong to several
  people: the amount is split in equal parts, by amounts or by percentages, and
  per-person statistics use those. Categories are shared by everyone.
- **Monthly targets.** Say how much to spend in a month, in all or by category,
  and see how much is left. The household has its targets, and each person can
  have their own.
- **The bank's file, instead of typing.** Choose the CSV or Excel file of any bank
  or card, give each name a category once, and look at everything before it is
  saved. What the ledger has already is not added twice. The file is read on your
  device: no bank account is linked.
- **Card payments from the bank's notifications**, on an iPhone. A shortcut hands
  them to your own server, and each waits for your answer: add it now, later, or
  not at all. You make the shortcut yourself, in about ten minutes.
- **Entry in seconds.** It starts from the amount, on a keypad that adds up
  (`12.5+3.2`). Subject and description complete themselves from past entries,
  and category and subcategory are proposed from the last time you used the same
  combination.
- **Fixed costs record themselves.** Rent, subscriptions, insurance: weekly,
  monthly or yearly repetition, catching up on days the app was closed, with a
  notice when a repetition is about to end.
- **Not only income and expenses.** A refund comes off what you spent, instead
  of passing for income. Invoices have sequential numbering per person and year
  and a payment status, and with contracts they are useful to anyone with
  occasional freelance income.
- **What the household owns, not only what it spends.** Funds, ETFs, shares, a
  savings account, a property: quantities, what they cost, what they are worth
  now, gains realised and not, what each of them earns per year, and how it is
  all split by type. Buying a fund is not treated as an expense — the money
  moved from one place you keep it to another — so it never distorts the
  spending figures, and a ledger entry is recorded alongside only if you ask for
  one.
- **Nothing to build, nothing to lock you in.** The interface comes ready to
  serve and fetches nothing from anywhere else, not even its typefaces. The
  server is Python with FastAPI and SQLite: two dependencies in total.
  A backup is one command and one file, the ledger is exported to Excel or CSV
  with a click, and the database opens in any SQLite tool.

## Compared with a cloud budgeting app

|  | DOMUS | Typical cloud budgeting app |
|---|---|---|
| Where the data lives | On your own machine, one SQLite file per budget | On the provider's servers |
| Access | A code you generate, revocable | Mandatory account with the provider |
| Cost | None | Subscription or advertising |
| Offline use | Complete, including entry (over HTTPS) | Absent or read-only |
| Shared household budget | Included, with per-person shares | Often paid |
| Several separate budgets | Included, with per-budget permissions | Often paid |
| Taking your data elsewhere | SQLite file + Excel, CSV and JSON export | Varies |

The comparison is deliberately generic: commercial apps change their terms
constantly, and a service named today may be gone tomorrow.

## What it does not do

Worth knowing before you download it:

- **It needs a machine left running** for devices to sync with each other. If
  it is off you keep working offline and everything lines up when it returns.
- **No automatic connection to banks or cards**: entries are typed in by hand, or
  come from a file you download yourself, or from a notification your own iPhone
  passes on and you confirm. That is also why there is nothing to authorise with
  any outside service.
- **Investment prices are typed in too**, by default. There is one exception you
  can switch on: `python manage.py quotes --enable` lets *your own server* look
  up prices for assets you have given a ticker to. Your phone still talks only
  to your server; the price provider learns that server's address and the
  symbols asked about, and nothing about quantities or amounts. It is off until
  somebody turns it on, and everything works without it.
- **Read-only prevents changes, it does not hide data.** A connected device
  holds a complete copy of the budget: revoking its code stops its access from
  that moment on, but erases nothing remotely. Give one only to someone who may
  see those numbers.
- **Offline needs HTTPS.** On a plain `http://192.168.…` address the app works
  perfectly while the server is reachable, but the browser will not let it
  install itself for offline use, so away from home it will not open at all.
  Setting up [Tailscale](docs/INSTALL.md#access-from-outside-the-house) fixes
  both this and syncing from outside; it is the recommended setup, and the
  install guide covers it step by step.
- **It installs from the browser** as a web app: there is no app store.
- **Tested on Windows**, with Linux and macOS instructions provided but less
  exercised.

## Getting started

```
git clone <this repository>
cd domus-budget
pip install -r server/requirements.txt

python server/seed_demo.py          # a demo budget with invented data
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

Open `http://localhost:8321`, enter that address and the access code the seed
script printed. Requires Python 3.11 or later.

Then:

- **[docs/INSTALL.md](docs/INSTALL.md)** — setting up the server for real, and
  the app on phones, step by step.
- The **Guide** inside the app (Settings → Guide) is the user manual: how to
  record an expense, split it, set up fixed costs, read the statistics. It
  works offline, in whichever language you have chosen.

## How it is built

- **Server**: Python FastAPI + **one SQLite file per budget** in
  `data/budgets/`. That is the authoritative copy. A separate registry,
  `data/registry.db`, holds budget names, access codes (hashed) and connected
  devices: financial data never passes through it.
- **Client**: a web app (PWA) served by the server, installable to the home
  screen of phones and computers. Every device keeps a **complete replica** of
  each budget it is connected to and works with no network; pending changes go
  to the server as soon as it is reachable (last-write-wins merge).
- **Access**: a request never names a budget. It carries a token, and the token
  decides both which budget it reaches and whether it may write there. The
  token is obtained once by trading an access code (`POST /api/pair`) and lasts
  until revoked.
- **Language** is a device preference, stored locally. It changes the interface
  and how dates and numbers are written; currency is a separate setting, and
  changing it converts nothing. Category names are data, not labels — they are
  typed by someone in the household — so they are never translated. New budgets are seeded from the language chosen at creation.

```
server/    FastAPI + SQLite (main.py, db.py, sync.py, filing.py, split.py,
           registry.py, backup.py, quotes.py, manage.py)
app/       the app: TypeScript and React over an engine in plain JavaScript
webapp/    the app as the server gives it out, built from app/
tools/     consistency checks, run with node
data/      registry.db + budgets/<id>.db (created by manage.py)
```

`webapp/` comes with the code, so that running DOMUS takes Python and nothing
else. Node is needed only to change the interface.

Inside `app/src/`:

- `core/` is the engine, with no interface in it: the replica on the device
  (`db.js`), syncing (`sync.js`), repetitions (`recurring.js`), and every figure
  the app shows (`formula.js`, `ledger.js`, `flows.js`, `portfolio.js` and the
  like). That is the arithmetic that is easy to get wrong and hard to notice, and
  being kept apart is what lets `tests/js/` test it.
- `screens/`, `forms/` and `components/` are what is on the screen, and `state/`
  is what connects it to the engine.
- `i18n/` holds the texts, and `styles/` the design system: [DESIGN.md](DESIGN.md)
  says how it looks and why, [PRODUCT.md](PRODUCT.md) who it is for.

Administration — creating budgets, issuing and revoking codes, backups, turning
price lookups on — happens only on the machine hosting the server, with
`python server/manage.py`. The app has no privileged surface at all.

Upgrading from an older version needs nothing: a budget file is brought up to date
on its first sync. `python server/manage.py upgrade` does the same thing in front
of you, if you would rather watch it happen. What each version brings is in the
[changelog](CHANGELOG.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The one rule that matters: `webapp/` is
built from `app/`, so change it there, build, and commit the two together.

## Support

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/umbymoscaq)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub%20Sponsors-ea4aaa?style=flat&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/umbi97)

DOMUS is free and stays that way: no paid tier, no locked features, and nothing
inside the app ever asks you for money. If it earned a place on your phone, you
can offer a coffee — it is a thank-you, not a subscription.

## Security

Found a vulnerability? Please report it privately — see
[SECURITY.md](SECURITY.md), which also sets out what the design does and does
not protect you from.

## Licence

MIT — see [LICENSE](LICENSE).
