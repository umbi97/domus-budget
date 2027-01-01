---
layout: page
title: "DOMUS — self-hosted household budget that works offline"
description: "A household budget you run on your own machine. Offline-first, installable on every phone, one SQLite file per budget, shared expenses with per-person shares. No account, no subscription, no cloud."
permalink: /
lang: en
alt_lang: it
alt_url: /it/
---

**A household budget that runs on your own computer, and keeps working with no
network at all.** No account with anyone, no subscription, no data on somebody
else's server. It installs on every phone like an ordinary app; devices catch
up by themselves when they are back on the home Wi‑Fi.

Income and expenses, invoices and contracts, with statistics — shared across a
household, with per-person shares. Available in English and Italian.

<p align="center">
  <img src="{{ '/screenshots/add.png' | relative_url }}" alt="Recording a household expense offline in DOMUS" width="230">
  <img src="{{ '/screenshots/movements.png' | relative_url }}" alt="The ledger — income and expenses, day by day, with their totals" width="230">
  <img src="{{ '/screenshots/stats.png' | relative_url }}" alt="Monthly targets, and household income and spending by month" width="230">
</p>

[Install it]({{ '/install/' | relative_url }}) ·
[Source on GitHub](https://github.com/umbi97/domus-budget) ·
[In italiano]({{ '/it/' | relative_url }})

## Does it really work offline?

Yes, and that is the normal case rather than a fallback. Every device holds a
**complete replica** of each budget it follows, so you can record the shopping
at the till with no signal and syncing happens by itself when you get home.

One caveat worth knowing before you start: offline needs the app served over
**HTTPS**. Browsers only let a site install itself for offline use on a secure
address, and a plain `http://192.168.…` is not one. Tailscale gives you a real
certificate in about ten minutes, and the
[install guide]({{ '/install/' | relative_url }}) walks through it.

## Do I need an account?

No. There is no provider to register with, because there is no provider. Getting
in needs an access code, but it is a code you generate yourself on your own
machine and can revoke whenever you like.

There is no telemetry, no bank account linked, and no gamification — no badges,
no streaks, no notifications chasing you.

## Where does my data actually live?

In one SQLite file per budget, on a machine you own. That file is the
authoritative copy. A backup is one command and one file, the ledger is exported
to Excel or CSV with a click, and the database opens in any SQLite tool — so
leaving is always possible.

A separate registry holds budget names, hashed access codes and connected
devices. Financial data never passes through it.

## Do I have to type everything?

No. Choose the CSV or Excel file that any bank or card lets you download, check
once which column is which, and give each name a category. Everything is shown
before it is saved, and what the ledger has already is not added twice. The file
is read on your device and goes nowhere.

On an iPhone, card payments can also come from the bank's notifications. A
shortcut you make yourself hands them to your own server, and each waits for your
answer: add it now, later, or not at all.

## Can a couple or a family share one budget?

That is what it was built for. An expense can belong to several people: the
amount is split in equal parts, by amounts or by percentages, and per-person
statistics use those. Categories are shared by everyone. Monthly spending targets
can be for the household or for one person.

One server can also host **separate** budgets — your own, an elderly parent's —
each with its own codes. A code grants either editing or read-only access, and a
single phone can follow several budgets, even on different servers.

## How does it compare with a cloud budgeting app?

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

Worth knowing before you install it:

- **It needs a machine left running** for devices to sync with each other. If it
  is off you keep working offline and everything lines up when it returns.
- **No automatic connection to banks or cards** — entries are typed in by hand, or
  come from a file you download and check yourself, or from a notification your own
  iPhone passes on and you confirm. That is also why there is nothing to authorise
  with any outside service.
- **Read-only prevents changes, it does not hide data.** A connected device
  holds a complete copy of the budget; revoking its code stops its access from
  that moment on but erases nothing remotely.
- **It installs from the browser** as a web app. There is no app store.
- **Tested on Windows**, with Linux and macOS instructions provided but less
  exercised.

## Getting started

```
git clone https://github.com/umbi97/domus-budget.git
cd domus-budget
pip install -r server/requirements.txt

python server/seed_demo.py          # a demo budget with invented data
cd server && python -m uvicorn main:app --host 0.0.0.0 --port 8321
```

Open `http://localhost:8321` and enter that address with the access code the
seed script printed. Requires Python 3.11 or later.

For a real installation — the server on a machine that stays on, the app on
phones, and HTTPS so offline works — follow the
[install guide]({{ '/install/' | relative_url }}).

Free software under the MIT licence. Python + FastAPI on the server, two
dependencies in total, and an interface that comes ready to serve.
