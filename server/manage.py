"""Budget administration, from the machine that hosts the server.

Whoever has access to this computer administers it: creating budgets and
issuing or revoking access codes happens only here, never from the app.

    python manage.py budgets
    python manage.py create "Home"
    python manage.py create "Casa" --seed-lang it
    python manage.py codes home
    python manage.py add-code home --label "Alex" --role editor
    python manage.py revoke-code 3
    python manage.py devices
    python manage.py revoke-device a1b2c3d4
    python manage.py rename home "New home"
    python manage.py upgrade
    python manage.py quotes
    python manage.py quotes --enable --provider yahoo
"""

import argparse
import sys

import db
import quotes
import registry

ROLE_LABELS = {"editor": "editor", "viewer": "read-only"}
ROLE_ARGS = {"editor": "editor", "viewer": "viewer",
             "read-only": "viewer", "readonly": "viewer"}


def budget_or_exit(budget_id: str):
    row = registry.get_budget(budget_id)
    if row is None:
        sys.exit(f"No budget '{budget_id}'. "
                 f"See:  python manage.py budgets")
    return row


def print_code(code: str, label: str, role: str, budget_name: str) -> None:
    print()
    print(f"  Code for \"{label or 'unlabelled'}\" "
          f"on \"{budget_name}\" ({ROLE_LABELS[role]}):")
    print()
    print(f"      {registry.format_code(code)}")
    print()
    print("  Write it down now: it cannot be read back.")
    print("  Whoever receives it enters it in the app once, "
          "when adding the budget.")
    print()


# --- commands -----------------------------------------------------------

def cmd_budgets(args) -> int:
    rows = registry.list_budgets()
    if not rows:
        print("No budgets yet. Create one with:  "
              "python manage.py create \"Home\"")
        return 0
    print(f"{'ID':<20} {'NAME':<28} {'CODES':>6} {'DEVICES':>8}")
    for row in rows:
        path = db.budget_db_path(row["id"])
        missing = "" if path.exists() else "   (file missing!)"
        print(f"{row['id']:<20} {row['name']:<28} {row['codes']:>6} "
              f"{row['devices']:>8}{missing}")
    return 0


def cmd_create(args) -> int:
    budget_id = args.id or registry.slugify(args.name)
    if not db.valid_budget_id(budget_id):
        sys.exit(f"Invalid id '{budget_id}': only lowercase letters, digits "
                 f"and hyphens are allowed (max 32 characters). "
                 f"Pass one with --id.")
    path = db.budget_db_path(budget_id)
    if path.exists():
        sys.exit(f"The file {path} already exists. Pick another id with --id.")
    registry.create_budget(budget_id, args.name)
    db.init_budget_db(path, args.seed_lang)
    print(f"Budget '{budget_id}' created: {path}")
    print("Now issue an access code:")
    print(f"  python manage.py add-code {budget_id} "
          f"--label \"Name\" --role editor")
    return 0


def cmd_upgrade(args) -> int:
    """Apply the current schema to budget files created by an older version.

    The server does this by itself on the first sync of each budget, so this is
    for the administrator who would rather see it happen than trust it did.
    """
    rows = ([budget_or_exit(args.budget)] if args.budget
            else registry.list_budgets())
    if not rows:
        print("No budgets yet.")
        return 0
    for row in rows:
        path = db.budget_db_path(row["id"])
        if not path.exists():
            print(f"{row['id']:<20} file missing: {path}")
            continue
        conn = db.get_connection(path)
        try:
            before = _table_names(conn)
            conn.executescript(db.SCHEMA)
            conn.execute("INSERT OR IGNORE INTO sync_state (key, value)"
                         " VALUES ('last_seq', 0)")
            conn.commit()
            added = sorted(_table_names(conn) - before)
        finally:
            conn.close()
        note = f"added {', '.join(added)}" if added else "already up to date"
        print(f"{row['id']:<20} {note}")
    return 0


def cmd_quotes(args) -> int:
    """Turn the optional price lookup on or off, or report where it stands."""
    if args.provider or args.enable or args.disable:
        try:
            quotes.configure(
                enabled=True if args.enable else False if args.disable else None,
                provider=args.provider,
            )
        except ValueError as exc:
            sys.exit(str(exc))
    print(f"Price quotes: {'on' if quotes.is_enabled() else 'off'}")
    print(f"Provider:     {quotes.provider_name()}"
          f"   (available: {', '.join(sorted(quotes.PROVIDERS))})")
    if quotes.is_enabled() and quotes.provider_name() not in quotes.PROVIDERS:
        print()
        print("  This provider is no longer available, so no prices are fetched.")
        print("  Choose another: python manage.py quotes --provider "
              f"{quotes.DEFAULT_PROVIDER}")
    elif quotes.is_enabled():
        print()
        print("  This machine asks the provider, so phones still talk only to")
        print("  this server. The provider sees this server's address and the")
        print("  symbols asked about — not quantities, and not what they are")
        print("  worth. Prices are only ever a suggestion: what gets recorded")
        print("  is an ordinary valuation you can edit or delete.")
    return 0


def _table_names(conn) -> set:
    return {r["name"] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'")}


def cmd_rename(args) -> int:
    budget_or_exit(args.budget)
    registry.rename_budget(args.budget, args.name)
    print(f"Budget '{args.budget}' renamed to \"{args.name}\".")
    return 0


def cmd_codes(args) -> int:
    rows = registry.list_codes(args.budget)
    if args.budget:
        budget_or_exit(args.budget)
    if not rows:
        print("No codes.")
        return 0
    print(f"{'ID':>4}  {'BUDGET':<16} {'LABEL':<22} {'ROLE':<10} "
          f"{'DEV.':>5}  STATUS")
    for row in rows:
        status = "revoked" if row["revoked_at"] else "active"
        print(f"{row['id']:>4}  {row['budget_id']:<16} "
              f"{(row['label'] or '-'):<22} {ROLE_LABELS[row['role']]:<10} "
              f"{row['devices']:>5}  {status}")
    return 0


def cmd_add_code(args) -> int:
    budget = budget_or_exit(args.budget)
    role = ROLE_ARGS.get(args.role)
    if role is None:
        sys.exit(f"Unknown role '{args.role}': use 'editor' or 'viewer'.")
    code = registry.add_code(args.budget, args.label, role)
    print_code(code, args.label, role, budget["name"])
    return 0


def cmd_revoke_code(args) -> int:
    try:
        dropped = registry.revoke_code(args.id)
    except ValueError as exc:
        sys.exit(str(exc))
    print(f"Code {args.id} revoked. Devices disconnected: {dropped}.")
    if dropped:
        print("Data already downloaded stays on those devices: revoking "
              "stops reading and writing from now on, it does not erase "
              "anything remotely.")
    return 0


def cmd_devices(args) -> int:
    rows = registry.list_sessions(args.budget)
    if not rows:
        print("No connected devices.")
        return 0
    print(f"{'TOKEN':<10} {'BUDGET':<16} {'DEVICE':<22} {'ROLE':<10} "
          f"LAST SEEN")
    for row in rows:
        name = row["device_name"] or (row["code_label"] or "") or "-"
        print(f"{row['token_hash'][:8]:<10} {row['budget_id']:<16} "
              f"{name[:22]:<22} {ROLE_LABELS[row['role']]:<10} "
              f"{row['last_seen_at']}")
    return 0


def cmd_revoke_device(args) -> int:
    if len(args.token) < 6:
        sys.exit("Pass at least 6 characters of the token (the TOKEN column "
                 "of 'python manage.py devices').")
    dropped = registry.revoke_session(args.token)
    print(f"Devices disconnected: {dropped}.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Budget administration")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("budgets", help="list the budgets").set_defaults(
        func=cmd_budgets)

    p = sub.add_parser("create", help="create a new, empty budget")
    p.add_argument("name")
    p.add_argument("--id", help="budget id (default: derived from the name)")
    # Categories are ordinary data once created: this only picks which
    # starting set is written, and only ever at creation time.
    p.add_argument("--seed-lang", default="en", choices=sorted(db.SEED_LANGS),
                   help="language of the starting categories (default: en)")
    p.set_defaults(func=cmd_create)

    p = sub.add_parser("quotes",
                       help="optional price lookup: state, on, off")
    p.add_argument("--enable", action="store_true")
    p.add_argument("--disable", action="store_true")
    p.add_argument("--provider", help=f"one of "
                   f"{', '.join(sorted(quotes.PROVIDERS))}")
    p.set_defaults(func=cmd_quotes)

    p = sub.add_parser("upgrade",
                       help="apply the current schema to existing budgets")
    p.add_argument("budget", nargs="?", help="one budget, or all of them")
    p.set_defaults(func=cmd_upgrade)

    p = sub.add_parser("rename", help="change a budget's name")
    p.add_argument("budget")
    p.add_argument("name")
    p.set_defaults(func=cmd_rename)

    p = sub.add_parser("codes", help="list the access codes")
    p.add_argument("budget", nargs="?")
    p.set_defaults(func=cmd_codes)

    p = sub.add_parser("add-code", help="issue an access code")
    p.add_argument("budget")
    p.add_argument("--label", default="",
                   help="who it is for, e.g. \"Alex\"")
    p.add_argument("--role", default="editor",
                   help="editor | viewer  (default: editor)")
    p.set_defaults(func=cmd_add_code)

    p = sub.add_parser("revoke-code",
                       help="revoke a code and disconnect its devices")
    p.add_argument("id", type=int)
    p.set_defaults(func=cmd_revoke_code)

    p = sub.add_parser("devices", help="list the connected devices")
    p.add_argument("budget", nargs="?")
    p.set_defaults(func=cmd_devices)

    p = sub.add_parser("revoke-device", help="disconnect a single device")
    p.add_argument("token", help="the first characters of the TOKEN column")
    p.set_defaults(func=cmd_revoke_device)

    return parser


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    registry.init_registry()
    args = build_parser().parse_args()
    try:
        return args.func(args)
    except ValueError as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    sys.exit(main())
