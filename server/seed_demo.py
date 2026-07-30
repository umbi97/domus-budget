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
                    **meta,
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
                **meta,
            }})
        day += timedelta(days=1)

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
