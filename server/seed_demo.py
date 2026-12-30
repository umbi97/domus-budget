"""Create a demo budget filled with invented data.

For screenshots, for trying the app before committing a household's real
finances to it, and for having something on screen while developing. Every
name and amount below is made up.

    python seed_demo.py                 # creates the budget "Demo"
    python seed_demo.py --id demo2 --months 6 --seed-lang it

It goes through sync.apply_changes rather than writing rows directly, so the
demo data takes exactly the path a device's data takes and gets the same
validation. Ids are deterministic (uuid5 of a fixed namespace), which makes
the script re-runnable: running it twice updates the same rows instead of
doubling them.
"""

import argparse
import random
import sys
import uuid
from datetime import date, datetime, timedelta, timezone

import db
import registry
import sync

NAMESPACE = uuid.UUID("6f9619ff-8b86-d011-b42d-00c04fc964ff")

MEMBERS = ["Alex", "Robin"]

# category -> subcategory -> (subject, low, high) in whole currency units.
# The ranges are what makes a demo look plausible: a supermarket run and a
# rent payment should not come out the same size.
PATTERNS = {
    "en": [
        ("Housing", "Rent", "Landlord", 850, 850),
        ("Housing", "Groceries", "Supermarket", 25, 95),
        ("Housing", "Electricity", "Power company", 45, 110),
        ("Housing", "Phone", "Mobile plan", 12, 18),
        ("Leisure", "Bar/Restaurant", "Trattoria", 18, 70),
        ("Leisure", "Cinema", "Cinema", 9, 22),
        ("Transport", "Fuel", "Petrol station", 40, 75),
        ("Transport", "Public transport", "Season ticket", 35, 35),
        ("Health", "Medicines", "Pharmacy", 8, 40),
        ("Gifts", "Birthday", "Bookshop", 15, 60),
    ],
    "it": [
        ("Alloggio", "Affitto", "Locatore", 850, 850),
        ("Alloggio", "Spesa", "Supermercato", 25, 95),
        ("Alloggio", "Elettricità", "Fornitore luce", 45, 110),
        ("Alloggio", "Telefono", "Piano mobile", 12, 18),
        ("Svago", "Bar/Ristorante", "Trattoria", 18, 70),
        ("Svago", "Cinema", "Cinema", 9, 22),
        ("Trasporti", "Carburante", "Distributore", 40, 75),
        ("Trasporti", "Trasporto pubblico", "Abbonamento", 35, 35),
        ("Salute", "Farmaci", "Farmacia", 8, 40),
        ("Regali", "Compleanno", "Libreria", 15, 60),
    ],
}

# Where salary lands in the starting taxonomy, per language.
SALARY = {
    "en": ("Taxes", "Salary", "Employer"),
    "it": ("Tasse", "Stipendio", "Datore di lavoro"),
}

# How much to spend in a month, in whole currency units: whose target it is (''
# for the household), the category ('' for everything), and the amount.
TARGETS = {
    "en": [("", "", 3200), ("", "Housing", 2100), ("", "Leisure", 450),
           ("", "Transport", 350), ("Robin", "Leisure", 250)],
    "it": [("", "", 3200), ("", "Alloggio", 2100), ("", "Svago", 450),
           ("", "Trasporti", 350), ("Robin", "Svago", 250)],
}

# Invented assets: one of each shape the portfolio has to handle. The ETF gets a
# monthly purchase plan, the share pays a dividend, the savings account is a
# single-unit asset paid into and earning interest, and one holding is sold at a
# profit so the realized figure is not always zero on a demo screenshot.
ASSETS = [
    # name, symbol, class, account, tracked, icon, monthly_units, unit_price
    ("World ETF", "VWCE.DE", "etf", "Broker", 1, "🌍", "2", 118.40),
    ("Euro Bonds", "IBGL.AS", "bond", "Broker", 1, "🏛️", "1", 96.20),
    ("A Big Company", "AAPL", "equity", "Broker", 1, "📱", None, 214.75),
    ("Savings account", "", "cash", "Bank", 0, "🏦", None, None),
]


def det_id(*parts) -> str:
    return str(uuid.uuid5(NAMESPACE, "|".join(str(p) for p in parts)))


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def build_changes(months: int, lang: str, rng: random.Random) -> list:
    now = iso_now()
    meta = {"device_id": "demo", "created_at": now, "updated_at": now,
            "deleted": 0}

    users = [{"id": det_id("user", name), "name": name, **meta}
             for name in MEMBERS]
    changes = [{"table": "users", "row": u} for u in users]

    patterns = PATTERNS[lang]
    salary_cat, salary_sub, salary_subject = SALARY[lang]
    today = date.today()
    start = today - timedelta(days=30 * months)

    day = start
    n = 0
    while day <= today:
        # Entered on the day they are dated, as in a budget somebody has kept:
        # the app lists what was recorded today.
        entered = {**meta, "created_at": f"{day.isoformat()}T06:00:00Z"}
        # One salary each, on the 27th.
        if day.day == 27:
            for user in users:
                amount = rng.randrange(1900, 2400) * 100
                changes.append({"table": "transactions", "row": {
                    "id": det_id("salary", user["name"], day.isoformat()),
                    "date": day.isoformat(),
                    "amount_cents": amount,
                    "direction": "income",
                    "subject": salary_subject,
                    "description": "",
                    "category": salary_cat,
                    "subcategory": salary_sub,
                    "shares": [{"user_id": user["id"], "share_cents": amount}],
                    **entered,
                }})

        # Rent on the 1st, then a handful of everyday expenses per day.
        for category, subcategory, subject, low, high in patterns:
            fixed = low == high
            if fixed and day.day != 1:
                continue
            if not fixed and rng.random() > 0.22:
                continue
            amount = low * 100 if fixed else rng.randrange(low * 100, high * 100)
            # Some expenses are shared, some are one person's.
            if rng.random() < 0.55:
                shares = [{"user_id": u["id"],
                           "share_cents": amount // len(users)} for u in users]
                shares[0]["share_cents"] += amount - sum(
                    s["share_cents"] for s in shares)
            else:
                who = rng.choice(users)
                shares = [{"user_id": who["id"], "share_cents": amount}]
            n += 1
            changes.append({"table": "transactions", "row": {
                "id": det_id("tx", n, day.isoformat(), subcategory),
                "date": day.isoformat(),
                "amount_cents": amount,
                "direction": "expense",
                "subject": subject,
                "description": "",
                "category": category,
                "subcategory": subcategory,
                "shares": shares,
                **entered,
            }})
        day += timedelta(days=1)

    changes += build_refund(changes, patterns[-1][1], today)
    changes += build_investments(start, today, users, meta, rng)
    return changes


def build_targets(categories, lang, today) -> list:
    """What the household means to spend, set half a year ago, and Robin's own
    for going out. They draw nothing from the random numbers either.

    `categories` is the id of each by name: the server made them up when it
    created the budget. One that has been renamed since is left without.
    """
    month = (today - timedelta(days=180)).strftime("%Y-%m")
    now = iso_now()
    targets = []
    for who, name, amount in TARGETS[lang]:
        if name and name not in categories:
            continue
        user_id = det_id("user", who) if who else ""
        category_id = categories[name] if name else ""
        targets.append({"table": "targets", "row": {
            "id": f"target:{user_id}:{category_id}:{month}",
            "user_id": user_id, "category_id": category_id, "month": month,
            "amount_cents": amount * 100,
            "device_id": "demo", "created_at": now, "updated_at": now,
            "deleted": 0,
        }})
    return targets


def build_refund(changes, subcategory, today) -> list:
    """The last present that was bought, taken back to the shop a week later.

    A refund is an expense below zero. This one draws nothing from the random
    numbers, so that everything else in the demo stays as it was.
    """
    week = timedelta(days=7)
    bought = [c["row"] for c in changes
              if c["table"] == "transactions"
              and c["row"]["subcategory"] == subcategory
              and c["row"]["date"] <= (today - week).isoformat()]
    if not bought:
        return []
    present = bought[-1]
    back = (date.fromisoformat(present["date"]) + week).isoformat()
    return [{"table": "transactions", "row": {
        **present,
        "id": det_id("refund", present["id"]),
        "date": back,
        "created_at": f"{back}T06:00:00Z",
        "amount_cents": -present["amount_cents"],
        "shares": [{**share, "share_cents": -share["share_cents"]}
                   for share in present["shares"]],
    }}]


def build_investments(start, today, users, meta, rng) -> list:
    """Assets, a purchase plan, a dividend, a sale, and a price history.

    Amounts are in the same integer cents the rest of the app uses, and unit
    quantities in micro-units (x 1e6) — the scale app/src/core/units.js parses into.
    """
    changes = []
    for order, (name, symbol, cls, account, tracked, icon, monthly, price) \
            in enumerate(ASSETS):
        asset_id = det_id("asset", name)
        changes.append({"table": "assets", "row": {
            "id": asset_id, "name": name, "symbol": symbol,
            "asset_class": cls, "account": account,
            # One of them belongs to a person, the rest to the household, so the
            # per-person view has something to show.
            "user_id": users[0]["id"] if cls == "equity" else "",
            "quantity_tracked": tracked, "icon": icon, "sort_order": order,
            "notes": "", "closed": 0, **meta,
        }})

        if not tracked:
            changes += _savings_history(asset_id, start, today, meta, rng)
            continue

        units = int(float(monthly) * 1_000_000) if monthly else None
        month = date(start.year, start.month, 1)
        while month <= today:
            buy_day = month.replace(day=min(5, 28))
            if start <= buy_day <= today:
                if units:
                    # The price wanders a little each month, so the average cost
                    # is a real average rather than one number repeated.
                    unit_price = price * (1 + rng.uniform(-0.12, 0.14))
                    amount = round(unit_price * float(monthly) * 100)
                    changes.append({"table": "investment_transactions", "row": {
                        "id": det_id("buy", name, buy_day.isoformat()),
                        "asset_id": asset_id, "date": buy_day.isoformat(),
                        "kind": "buy", "quantity_micro": units,
                        "amount_cents": amount + 100, "fees_cents": 100,
                        "notes": "", "linked_transaction_id": None, **meta,
                    }})
                # A price for the end of each month: the value series needs a
                # point per bucket to have a shape at all.
                eom = (month.replace(day=28) + timedelta(days=4))
                eom = eom.replace(day=1) - timedelta(days=1)
                if eom <= today:
                    quote = price * (1 + rng.uniform(-0.10, 0.16))
                    changes.append({"table": "valuations", "row": {
                        # The id a hand-typed price would get, so the demo does
                        # not depend on a second convention.
                        "id": f"{asset_id}:{eom.isoformat()}",
                        "asset_id": asset_id, "date": eom.isoformat(),
                        "unit_price_micro_cents": round(quote * 100 * 1_000_000),
                        "source": "manual", **meta,
                    }})
            month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)

        # And one for today, or every position on the demo screen would carry a
        # "price out of date" badge: the month-end prices above stop at the last
        # completed month, which is up to five weeks ago.
        quote = price * (1 + rng.uniform(-0.08, 0.18))
        changes.append({"table": "valuations", "row": {
            "id": f"{asset_id}:{today.isoformat()}",
            "asset_id": asset_id, "date": today.isoformat(),
            "unit_price_micro_cents": round(quote * 100 * 1_000_000),
            "source": "manual", **meta,
        }})

        if cls == "equity":
            one_off = start + timedelta(days=45)
            if one_off <= today:
                changes.append({"table": "investment_transactions", "row": {
                    "id": det_id("buy-one", name),
                    "asset_id": asset_id, "date": one_off.isoformat(),
                    "kind": "buy", "quantity_micro": 8_000_000,
                    "amount_cents": round(price * 8 * 100) + 200,
                    "fees_cents": 200, "notes": "", "linked_transaction_id": None,
                    **meta,
                }})
            payday = start + timedelta(days=150)
            if payday <= today:
                changes.append({"table": "investment_transactions", "row": {
                    "id": det_id("div", name),
                    "asset_id": asset_id, "date": payday.isoformat(),
                    "kind": "dividend", "quantity_micro": 0,
                    "amount_cents": 4_250, "fees_cents": 0, "notes": "",
                    "linked_transaction_id": None, **meta,
                }})
            sold = start + timedelta(days=240)
            if sold <= today:
                changes.append({"table": "investment_transactions", "row": {
                    "id": det_id("sell", name),
                    "asset_id": asset_id, "date": sold.isoformat(),
                    "kind": "sell", "quantity_micro": 3_000_000,
                    "amount_cents": round(price * 1.22 * 3 * 100) - 150,
                    "fees_cents": 150, "notes": "", "linked_transaction_id": None,
                    **meta,
                }})
    return changes


def _savings_history(asset_id, start, today, meta, rng) -> list:
    """A single-unit asset: paid into monthly, earning interest once a year.

    Its price *is* its whole value, so each valuation is the balance — which is
    why a deposit account needs no quantity at all.
    """
    changes = []
    # The opening balance is a payment in like any other. Starting from a figure
    # with no operation behind it would show 3000.00 of value that nothing
    # explains — which the screen would quite rightly call a gain.
    balance = 300_000
    changes.append({"table": "investment_transactions", "row": {
        "id": det_id("deposit-opening"),
        "asset_id": asset_id, "date": start.isoformat(),
        "kind": "buy", "quantity_micro": 0, "amount_cents": balance,
        "fees_cents": 0, "notes": "", "linked_transaction_id": None, **meta,
    }})
    month = date(start.year, start.month, 1)
    while month <= today:
        pay_day = month.replace(day=min(10, 28))
        if start <= pay_day <= today:
            amount = rng.randrange(100, 400) * 100
            balance += amount
            changes.append({"table": "investment_transactions", "row": {
                "id": det_id("deposit", pay_day.isoformat()),
                "asset_id": asset_id, "date": pay_day.isoformat(),
                "kind": "buy", "quantity_micro": 0,
                "amount_cents": amount, "fees_cents": 0, "notes": "",
                "linked_transaction_id": None, **meta,
            }})
            if pay_day.month == 12:
                interest = round(balance * 0.02)
                balance += interest
                changes.append({"table": "investment_transactions", "row": {
                    "id": det_id("interest", pay_day.isoformat()),
                    "asset_id": asset_id, "date": pay_day.isoformat(),
                    "kind": "dividend", "quantity_micro": 0,
                    "amount_cents": interest, "fees_cents": 0, "notes": "",
                    "linked_transaction_id": None, **meta,
                }})
            eom = (month.replace(day=28) + timedelta(days=4))
            eom = eom.replace(day=1) - timedelta(days=1)
            if eom <= today:
                changes.append({"table": "valuations", "row": {
                    "id": f"{asset_id}:{eom.isoformat()}",
                    "asset_id": asset_id, "date": eom.isoformat(),
                    # One unit is held, so the unit price is the balance.
                    "unit_price_micro_cents": balance * 1_000_000,
                    "source": "manual", **meta,
                }})
        month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)

    # Today's balance, so the account is not shown with a month-old figure.
    changes.append({"table": "valuations", "row": {
        "id": f"{asset_id}:{today.isoformat()}",
        "asset_id": asset_id, "date": today.isoformat(),
        "unit_price_micro_cents": balance * 1_000_000,
        "source": "manual", **meta,
    }})
    return changes


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(
        description="Create a budget filled with invented demo data.")
    parser.add_argument("--id", default="demo", help="budget id (default: demo)")
    parser.add_argument("--name", default="Demo", help="budget name")
    parser.add_argument("--months", type=int, default=12,
                        help="how much history to invent (default: 12)")
    parser.add_argument("--seed-lang", default="en", choices=sorted(db.SEED_LANGS),
                        help="language of the starting categories")
    args = parser.parse_args()

    if not db.valid_budget_id(args.id):
        sys.exit(f"Invalid id {args.id!r}.")

    registry.init_registry()
    path = db.budget_db_path(args.id)
    if registry.get_budget(args.id) is None:
        registry.create_budget(args.id, args.name)
    db.init_budget_db(path, args.seed_lang)

    # Same seed every run: the same demo, so screenshots stay comparable.
    rng = random.Random(20260101)
    changes = build_changes(args.months, args.seed_lang, rng)

    conn = db.get_connection(path)
    try:
        categories = {row["name"]: row["id"] for row in conn.execute(
            "SELECT id, name FROM categories WHERE deleted = 0")}
        changes += build_targets(categories, args.seed_lang, date.today())
        results = sync.apply_changes(conn, changes)
        conn.commit()
    finally:
        conn.close()

    rejected = [r for r in results if r.get("status") == "rejected"]
    print(f"Budget '{args.id}': {len(changes) - len(rejected)} rows written"
          f" to {path}")
    if rejected:
        print(f"  {len(rejected)} rejected, first: {rejected[0]}")
    code = registry.add_code(args.id, "demo device", "editor")
    print("\n  Access code for the app:\n")
    print(f"      {registry.format_code(code)}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
