# DOMUS — Product & Design Brief

*Prepared for UX/UI redesign proposals. This document describes the product, its purpose, its users, and its functionality. It intentionally contains no screenshots or descriptions of the current interface, so that design proposals are not anchored to the existing (temporary, placeholder) frontend.*

---

## 1. Overview

DOMUS is a household finance app built around a simple idea: your family's financial data should belong to your family, not to a company. It is **self-hosted** (each household runs its own private instance, typically on a small home server), **offline-first** (it works fully without an internet connection and syncs opportunistically), and requires **no account, no subscription, and no cloud provider**.

Where mainstream budgeting apps (think YNAB, Mint-style tools) ask users to create an account, hand over bank credentials, and trust a company's servers with their financial history, DOMUS flips the model: the household owns the server, owns the data file, and grants access to specific people via simple codes — nothing is stored or processed anywhere else.

Beyond day-to-day expense tracking, DOMUS also covers two adjacent needs that households often juggle in separate tools: **freelance/occasional invoicing** (for members with side income) and **lightweight investment/net-worth tracking** (for households who want to see their savings and portfolio alongside their spending, without a dedicated brokerage-linked app).

## 2. The problem it solves

- **Privacy and ownership.** Cloud budgeting apps require trusting a third party with a complete picture of a household's financial life — income, spending habits, savings, sometimes bank credentials. Many households are uncomfortable with this, especially as such apps increasingly require subscriptions and monetize data.
- **Shared household visibility without shared logins.** Money in a household is usually managed by more than one person, but most personal finance apps are built around a single-user account model, making shared, transparent household budgeting awkward.
- **Reliability regardless of connectivity.** Financial entry often happens in the moment — at a shop, in a car, while traveling — where connectivity may be poor or unavailable. An app that requires a live connection to function creates friction exactly when it matters most.
- **Fragmentation across tools.** Households with any income complexity beyond a single paycheck (freelance work, investments, rentals) often end up juggling a budgeting app, a separate invoicing tool, and a separate portfolio tracker. DOMUS aims to cover the common cases of all three in one place.

## 3. Target users

- **Privacy-conscious households** who want full ownership and control of their financial data and are unwilling to hand it to a cloud service.
- **Technically comfortable self-hosters** — someone in the household (or a trusted friend/relative) is willing to run a small always-on server (e.g., a home server, NAS, or a low-cost cloud box, often reachable via a private network like Tailscale) on behalf of the household. The *server operator* may be technical, but the **day-to-day users are not** — they simply open an app on their phone.
- **Multi-generational carers** — for example, an adult managing their own household's finances *and* helping an elderly parent track theirs, from the same device, without mixing the two.
- **Freelancers and occasional earners within a household** — members who issue invoices or receive contract payments alongside regular household income and want that income tracked and reported correctly, including formal running invoice numbers.
- **Households with modest investment portfolios** — savings accounts, ETFs, funds, individual shares, crypto, or property — who want a simple net-worth and performance view without opening a separate brokerage app, and without DOMUS conflating "money invested" with "money spent."

Across all of these, users span a wide range of technical comfort — the app must feel approachable to the least technical household member (e.g., a parent doing quick daily entry) even though the underlying system (self-hosting, pairing codes) is more technical than a typical consumer app.

## 4. Design goals for the redesign

- **Responsive across devices, mobile-first.** Daily data entry will most often happen on a phone; browsing history, reviewing statistics, and managing settings may happen on a phone, tablet, or desktop. The experience needs to feel native and complete at every size, not just "not broken."
- **Feels like an app, not a website.** DOMUS is installable to a home screen. The visual and interaction design should reinforce that — fast, direct, app-like — rather than reading as a marketing site or an admin panel.
- **Light and dark theme support.** Households will use this at all times of day; theming should be a first-class part of the visual system, not an afterthought.
- **Effortless, fast entry as the core daily interaction.** The single most frequent action in this app is logging an expense or income in a few seconds. Whatever navigation and layout system is proposed, this interaction should be the fastest, lowest-friction path in the entire app.
- **Legibility for shared, non-account-based use.** Multiple household members use the same "budget" (see Glossary) without individual logins. The design should make it easy to tell, at a glance, whose entry is whose, and who a given expense is split across.
- **Read-only ("viewer") access must feel intentional, not broken.** Some people will only ever be able to view data, never edit it. That mode needs a coherent, well-designed experience of its own — not a degraded version of the editor experience.
- **Connectivity state is core UI, not an edge case.** Because the app is offline-first with background sync, states like "working offline," "syncing," "changes pending," and "sync conflict" are things users will regularly encounter and need to understand at a glance — these deserve deliberate, considered design treatment, not generic error banners.
- **Approachable despite technical underpinnings.** Concepts like pairing codes, roles, and multiple "budgets" need interfaces that make sense to non-technical users, even though they map to a more technical reality underneath.

## 5. Information architecture

Functionally, the app is organized around five areas a household moves between, plus a help/reference area:

- **A fast-entry area** for logging new income, expenses, invoices, contracts, and investment activity.
- **A history/ledger area** for browsing, filtering, and editing everything that's been recorded.
- **A statistics/reporting area** for understanding spending and income patterns over time.
- **An investments area** for tracking what the household owns and how it's performing, kept conceptually separate from everyday spending.
- **A settings area** for managing household members, the spending category system, recurring entries, preferences, sync/backup, and access.
- **A help area** with an in-app guide.

Cut across all of these is the concept of the **"budget"** — a household's entire dataset — including the ability to belong to or switch between more than one (e.g., one's own household and a relative's), and to see one's current access role (full edit vs. view-only) at all times.

This document deliberately does not prescribe a specific navigation pattern (tab bar, sidebar, drawer, etc.) — proposing the right information architecture and navigation model for these areas, across device sizes, is part of what we're asking the design firm to bring.

## 6. Feature inventory

### 6.1 Fast entry
The primary, highest-frequency screen in the app. Supports creating four kinds of records:
- **Income or expense**: amount (supports typing simple arithmetic, e.g. "12.50 + 3.20", for quick tallying), date, a free-text subject and description with smart autocomplete drawn from past entries, a category and subcategory (from a household-editable, icon-based taxonomy), and one or more household members the entry applies to — an expense can be attributed to and split across multiple people. Any entry can optionally be set to repeat on a schedule (weekly, monthly, yearly) instead of being one-off.
- **Invoice**: for members with freelance/occasional professional income — issuer, date, an automatically-suggested sequential invoice number (tracked per person, per year, as most invoicing conventions require), amount, recipient, and payment status (paid/unpaid, with payment date).
- **Contract**: a simpler occasional-income record (contractor, person, date, amount, notes) for payments that don't need formal invoice numbering.
- **Investment activity**: buying, selling, recording a dividend, or recording a fee against a held asset (see 6.4), with the option to also mirror the cash movement into ordinary income/expense tracking if the household wants it reflected there too.

The entry experience also surfaces **renewal/expiry reminders** — a gentle prompt when a recurring item is nearing its end date, so the household can decide to extend it or let it lapse. Users with view-only access see a clear message that entry isn't available to them, rather than a broken/disabled form.

### 6.2 History / ledger
A unified, searchable record of everything entered, viewable by type (income/expenses, invoices, contracts):
- Filter by date range, person, category, amount, payment status, and free-text search on subject/description/notes, with active filters clearly visible and removable individually.
- Sort by date or amount.
- A running total/summary reflecting whatever filter is currently applied.
- Entries grouped by day, loading progressively as the user scrolls through history.
- Tapping any entry opens it for editing (or, for view-only users, simply for closer inspection), with deletion available and easily undoable.

### 6.3 Statistics
A reporting view that turns recorded activity into an understanding of household finances over a chosen time period (with quick presets like "this month," "this year," or a custom range), optionally filtered to one household member:
- A top-line summary of income, expenses, and balance for the period, with comparison against the previous equivalent period.
- A visual breakdown of spending (and income) by category and subcategory, with each category's share of the total and how it's trending versus the prior period.
- A trend view over time, letting the user compare multiple categories' trajectories against each other and against total spending, at different levels of time granularity (monthly, quarterly, yearly).
- A visible callout when there are unpaid invoices within the period, since that affects how "income" should be read.

### 6.4 Investments
A distinct net-worth and portfolio view — deliberately separate from day-to-day spending, since buying an investment is treated as *moving* money, not *spending* it.
- Households can track a mix of asset types — funds, ETFs, individual shares, bonds, crypto, savings accounts, and property — each optionally owned by the whole household or by one member.
- Top-line figures show current total value, how much has been put in, and overall gain or loss.
- A breakdown shows how holdings are distributed across asset types, and a value-over-time view shows how the portfolio has grown (or not) against what's been contributed.
- Each individual holding has its own detail view: current value, invested amount, unrealized and realized gains, any income received (e.g., dividends), fees paid, and its full history of buy/sell/dividend/fee activity.
- Prices can be entered manually, or — optionally, if the household chooses to enable it — looked up automatically for holdings with a recognized ticker/symbol.
- Holdings that are no longer active can be closed (keeping their history for the record) without cluttering the current view.

### 6.5 Settings
A single place for household- and device-level configuration:
- **Household members** — add, rename, and manage the people expenses and investments can be attributed to.
- **Categories** — a fully editable, reorderable, icon-based taxonomy shared by the whole household, used throughout entry, history, and statistics.
- **Recurring items** — an overview of everything set to repeat, with status (active, paused, ending soon), and the ability to adjust, pause, or end a recurrence.
- **Preferences** — language and currency display settings.
- **Access & sync** — a view of the current budget's sync status, and the ability to trigger a manual sync.
- **Backup** — a one-click export of the household's complete data for safekeeping or portability.
- **Help** — access to the in-app guide.

### 6.6 Cross-cutting: households, access, and sync
These behaviors touch every part of the app rather than living on one screen:
- A household can be accessed by multiple people/devices via a simple, shareable **access code** — there are no individual accounts or passwords. Each code grants either full **edit** access or **view-only** access, and can be revoked at any time by whoever administers the household's server.
- A single device (e.g., one person's phone) can be paired to and switch between **more than one household's data** — useful, for example, for someone helping manage a relative's finances alongside their own.
- Because the app works fully offline, the interface needs to clearly and calmly communicate state: working offline, changes waiting to sync, sync in progress, sync complete, and rare conflicts (e.g., two people editing related data while both offline) — these are normal, expected states, not error conditions.

## 7. Glossary of key concepts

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

## 8. Competitive positioning

DOMUS sits in the same problem space as mainstream household budgeting apps (e.g., YNAB, Mint-style tools), but is positioned squarely for households who want the *opposite* of the cloud-account model those apps require: no subscription, no company holding their financial history, no bank-credential sharing. It trades some of the convenience of a hosted SaaS product for full data ownership, offline reliability, and simple, code-based sharing among household members — while still aiming to feel as polished, fast, and pleasant to use day-to-day as a best-in-class commercial app.

## 9. Constraints and non-goals

- **No bank-account linking or transaction aggregation.** All entry is manual/deliberate; DOMUS does not connect to banks or import transactions automatically.
- **No gamification or engagement-driving notifications.** The tone is calm and utilitarian, not attention-seeking.
- **Effectively single-currency per household.** Amounts are tracked as plain values with a display currency preference — DOMUS does not do multi-currency conversion.
- **Self-hosted only.** DOMUS is not, and will not become, a multi-tenant cloud SaaS product — every household runs its own independent instance.

## 10. What we're asking of the design firm

We're looking for a complete UX/UI redesign proposal covering:
- A responsive design system and visual identity for DOMUS, working cleanly from mobile through desktop.
- A proposed information architecture and navigation model for the functional areas described in Section 5 and 6.
- Thoughtful design treatment of the "invisible" states that are core to this product's identity: offline mode, syncing, pending changes, conflicts, view-only access, empty states, and onboarding for a first-time household setting up its budget.
- A design language that feels trustworthy, calm, and precise — appropriate for a tool handling household finances — while remaining fast and low-friction for the daily habit of logging entries.
