# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The interface is React 19 + Vite + TypeScript, styled with CSS and CSS-variable design tokens,
over an engine in plain JavaScript that keeps a full copy of the budget on the device and
syncs it. The server is FastAPI + SQLite. DOMUS is self-hosted, so the interface ships
already built, as static files that each household's own instance serves: nobody needs Node
to run it.

## Users

DOMUS is used by a **whole household**, not an individual, and its users span a wide
range of technical comfort. The design must be approachable to the least technical
member even though the system underneath (self-hosting, pairing codes, roles) is more
technical than a typical consumer app.

- **The daily enterer.** Any household member logging an expense in the moment — at a
  shop, in a car, while traveling, often on a phone with poor or absent connectivity.
  Their job is to record an amount, what it was for, and who it applies to, in a few
  seconds, and get on with their day. This is the highest-frequency user and the
  highest-frequency job in the product.
- **The household reviewer.** Someone sitting down weekly or monthly — phone, tablet or
  desktop — to browse history, correct entries, and understand where money went.
- **The server operator.** The technically comfortable person in (or adjacent to) the
  household who runs the always-on instance, often on a home server or NAS reachable
  over a private network such as Tailscale, and who administers access codes. May be the
  only technical person involved.
- **The multi-generational carer.** One person managing their own household's finances
  *and* helping a relative track theirs, from the same device, without mixing the two.
- **The freelancer / occasional earner.** A member who issues invoices or receives
  contract payments alongside regular household income, and needs that income tracked
  and reported correctly — including formal, sequential invoice numbering.
- **The view-only member.** Someone whose access code grants inspection but never
  editing. This is a permanent, intentional mode of use, not a degraded state.

## Product Purpose

A household finance app built on the premise that a family's financial data should
belong to that family. DOMUS records day-to-day income and expenses, freelance invoicing
and contract income, and lightweight investment/net-worth tracking — in one place, on
hardware the household owns.

Success is a household that keeps using it: entry stays fast enough to become a habit,
the record stays trustworthy enough to make decisions from, and shared visibility works
without anyone holding a login.

## Positioning

Mainstream budgeting tools (YNAB, Mint-style products) require an account, often bank
credentials, and trust in a company's servers. DOMUS inverts every term of that deal:
the household owns the server, owns the data file, and grants access to specific people
via simple shareable codes. No account, no subscription, no cloud provider, no
multi-tenant SaaS — ever.

Two claims a neighboring product could not truthfully copy:

- **Offline is the design center, not a fallback.** The app works fully without a
  connection and syncs opportunistically. Entry — the thing users do most — never
  depends on the network.
- **Shared household use without individual logins.** Members are labels for
  attribution and splitting, not accounts. Access is a code with a role attached.

It trades hosted-SaaS convenience for data ownership, offline reliability, and simple
code-based sharing — while still aiming to feel as polished and fast as a best-in-class
commercial app.

## Operating Context

- **Entry happens in motion.** Phone, one hand, at a checkout or in a car, sometimes
  with no signal. Seconds matter.
- **Review happens seated.** Phone, tablet or desktop, at a kitchen table or a desk.
- **The app is installable to a home screen** and must read as an app, not a website or
  an admin panel.
- **Connectivity state is normal, not exceptional.** Working offline, changes waiting to
  sync, sync in progress, sync complete, and the rare entry the server refuses (two people
  using the same invoice number while both offline) are routine conditions users encounter regularly and must
  understand at a glance.
- **One device may hold more than one household's data** and switches between them.
- **Access is administered out-of-band** by the server operator, who issues and revokes
  codes.

## Capabilities and Constraints

### Functional areas

Five areas the household moves between, plus a help/reference area: fast entry;
history/ledger; statistics/reporting; investments; settings; help. Cutting across all of
them is the **budget** concept, including switching between more than one and seeing the
current access role at all times. No navigation pattern is prescribed by the brief.

### Confirmed functionality

- **Fast entry** — four record types: income/expense (amount supporting typed
  arithmetic, date, subject and description with autocomplete from past entries,
  category and subcategory, one or more members with splitting, optional recurrence);
  invoice (issuer, date, auto-suggested sequential number per person per year, amount,
  recipient, paid/unpaid with payment date); contract (contractor, person, date, amount,
  notes); investment activity (buy/sell/dividend/fee against a held asset, optionally
  mirrored into ordinary income/expense). Plus renewal/expiry reminders for recurrences
  nearing their end date, and a purpose-built view-only variant.
- **History/ledger** — unified searchable record viewable by type; filters for date
  range, person, category, amount, payment status and free text, each individually
  removable; sort by date or amount; a running total reflecting the active filter;
  grouped by day, loading progressively; tap to edit or inspect; delete with easy undo.
- **Import and export** — a bank's or a card's CSV or Excel file, with columns matched
  once per kind of file; transactions gathered by name and filed name by name; duplicates
  recognised across files, devices and entries typed by hand; nothing written before a
  final confirmation, and the whole file undoable. The ledger as listed goes out as an
  Excel or CSV file.
- **Payments from notifications** — on an iPhone, a shortcut the household makes hands
  the bank's card notifications to its own server; each payment waits on the phone it
  came from until somebody adds it, puts it off or leaves it out. With the server off,
  it can be taken from a file the shortcut leaves on the phone. Name and category are
  proposed from past entries, repeats are shown once, and likely duplicates are named.
- **Statistics** — period presets and custom ranges, optional single-member filter;
  income/expense/balance top line with prior-period comparison; category and subcategory
  breakdown with share-of-total and trend; multi-category trend comparison at monthly,
  four-monthly and yearly granularity; a callout when unpaid invoices fall inside the
  period. Monthly targets, for the household or one member, on categories and on
  everything spent: how much is left, month by month, and back in time.
- **Investments** — mixed asset types (fund, ETF, share, bond, crypto, savings account,
  property), owned by the household or one member; total value, contributed, gain/loss;
  yearly return for each holding and for all of them, once the money has been in for a
  year; allocation by type; value-over-time against contributions; per-holding detail with
  unrealized and realized gains, income, fees and full activity history; manual prices
  with optional ticker lookup if the household enables it; closable holdings that retain
  history.
- **Settings** — members; a fully editable, reorderable, icon-based category taxonomy
  shared household-wide; recurring items with status and pause/adjust/end; language and
  currency display preferences; sync status with manual trigger; one-click JSON
  export; help.
- **Access & sync** — shareable access codes granting **edit** or **view-only**,
  revocable by the server operator; one device pairs to and switches between multiple
  households.

### Constraints and non-goals

- **No bank linking or transaction aggregation.** Entries are typed, or come from a file
  somebody downloaded, chose and checked, or from a notification their own phone passed on
  and they confirmed: always deliberate, and never recorded by itself.
- **No gamification, no engagement-driving notifications.** The tone is calm and
  utilitarian.
- **Effectively single-currency per household.** Plain values plus a display-currency
  preference; no conversion.
- **Self-hosted only.** Never a multi-tenant cloud product.
- **English and Italian**, both complete. Language and currency are preferences of the
  device, in Settings.

### Terminology (the app's shared vocabulary — UI copy uses these words)

| Term | Meaning |
|---|---|
| **Budget** | A household's entire financial dataset — effectively "the household's ledger." A device can be connected to more than one. |
| **Member** | A person in the household. Not a login/account — just a label used to attribute and split income, expenses, and investment ownership. |
| **Transaction** | A single income or expense entry, split across one or more members. |
| **Invoice** | A formal, sequentially-numbered record of freelance/professional income issued by a household member. |
| **Contract** | A simpler occasional-income record, without formal invoice numbering. |
| **Recurrence** | A rule that automatically generates a transaction, invoice, or contract on a repeating schedule until paused or ended. |
| **Category / Subcategory** | The household's shared, customizable system for classifying income and expenses. |
| **Asset** | Something the household owns for investment purposes — a fund, shares, crypto, a savings account, property, etc. |
| **Investment activity** | A buy, sell, dividend, or fee event against a held asset. |
| **Valuation** | A recorded price/value for an asset at a point in time, used to calculate current worth and performance. |
| **Role** | What a given access code/device is allowed to do: full edit access, or view-only. |

## Brand Commitments

- **Name:** DOMUS.
- **Voice:** calm, precise, utilitarian, trustworthy. Never attention-seeking, never
  congratulatory, never gamified. Appropriate for a tool handling household finances.
- **Visual identity:** `DESIGN.md`.

## Evidence on Hand

- `docs/reference/domus-design-brief.md` — the complete product brief; the source of the
  facts above.
- **No real household data, no real users, no testimonials, no benchmarks, no pricing,
  no deployment statistics exist.** All demo content is authored and must be
  labeled synthetic. Commercial and factual claims must not be invented.

## Product Principles

1. **Entry is the product.** The single most frequent action is logging an amount in a
   few seconds. Whatever the navigation model, this must be the fastest, lowest-friction
   path in the entire app — never behind a nav hop it could avoid.
2. **State is content, not an alert.** Offline, pending, syncing, synced, and refused
   are ordinary conditions of use. They get deliberate, calm, always-legible design —
   never a generic error banner.
3. **Whose is whose, at a glance.** Because members share one budget with no logins,
   attribution and splitting must be readable without opening anything.
4. **View-only is a designed mode.** Read access gets a coherent experience of its own,
   not an editor with the controls greyed out.
5. **Approachable over a technical reality.** Pairing codes, roles, and multiple budgets
   must make sense to the least technical member of the household.
6. **Calm and precise beats expressive.** The tool disappears into the task; personality
   lives in the exactness of details, not in decoration.

## Accessibility & Inclusion

Users span a wide range of technical comfort and ages — including elderly members whose
finances a relative helps manage. That implies generous touch targets, unambiguous
labels, legible numerals at real reading distances, and no reliance on color alone to
convey state (offline, pending, unpaid). Light and dark themes are a first-class
requirement because households use this at all hours. No formal conformance standard has
been established by the brief.
