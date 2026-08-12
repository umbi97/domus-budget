"""Last-write-wins merge logic for /api/sync.

Protocol:
  request  {device_id, last_seq, changes: [{table, row}]}
  response {new_seq, results: [{table, id, status, reason?}],
            changes: [{table, row}]}   # every row with server_seq > last_seq

Merge rule: a change is applied when the row does not exist yet or when its
(updated_at, device_id) tuple is strictly greater than the stored one —
the device_id acts as a deterministic tiebreaker for identical timestamps.
Budget data is append-mostly, so plain LWW is safe here.
"""

import json
import sqlite3

from db import next_seq, current_seq

SYNCED_TABLES = ("users", "categories", "transactions", "invoices",
                 "contracts", "assets", "investment_transactions",
                 "valuations", "recurrences")

# Investment records: the values the app knows. Kept here rather than as CHECK
# constraints in the schema, because a CHECK cannot be altered in SQLite
# without rebuilding the table — see the note above `assets` in db.py.
ASSET_CLASSES = ("equity", "bond", "etf", "fund", "crypto", "cash",
                 "property", "other")
INVESTMENT_KINDS = ("buy", "sell", "dividend", "fee")
VALUATION_SOURCES = ("manual", "quotes")

TABLE_FIELDS = {
    "users": ("name",),
    "categories": ("name", "icon", "sort_order", "subcategories"),
    "transactions": (
        "date", "amount_cents", "direction", "subject", "description",
        "category", "subcategory",
    ),
    "invoices": (
        "user_id", "year", "number", "invoice_type", "issue_date",
        "amount_cents", "subject", "payment_date", "notes",
    ),
    "contracts": (
        "user_id", "payment_date", "amount_cents", "contractor", "notes",
    ),
    "assets": (
        "name", "symbol", "asset_class", "account", "user_id",
        "quantity_tracked", "icon", "sort_order", "notes", "closed",
    ),
    "investment_transactions": (
        "asset_id", "date", "kind", "quantity_micro", "amount_cents",
        "fees_cents", "notes", "linked_transaction_id",
    ),
    "valuations": (
        "asset_id", "date", "unit_price_micro_cents", "source",
    ),
    "recurrences": (
        "record_type", "frequency", "start_date", "end_date", "resume_date",
        "active", "template",
    ),
}

# Fields that travel as JSON values in the sync payload but are stored as
# serialized TEXT columns (like `shares`, minus the child table).
JSON_FIELDS = {
    "categories": ("subcategories",),
    "recurrences": ("template",),
}

META_FIELDS = ("device_id", "created_at", "updated_at", "deleted")

# Every field above that lands in a TEXT column. These used to be unchecked:
# _upsert binds whatever arrives straight to sqlite3, so a value that is not a
# string, bytes, int, float or None raised InterfaceError *inside* the loop —
# an unhandled 500 that never reached conn.commit(), silently discarding every
# other change batched into the same request. Checking the type here turns that
# into one rejected row and a batch that still lands.
TEXT_FIELDS = {
    "users": ("name",),
    "categories": ("name", "icon"),
    "transactions": ("date", "direction", "subject", "description",
                     "category", "subcategory"),
    "invoices": ("user_id", "invoice_type", "issue_date", "subject",
                 "payment_date", "notes"),
    "contracts": ("user_id", "payment_date", "contractor", "notes"),
    "assets": ("name", "symbol", "asset_class", "account", "user_id", "icon",
               "notes"),
    "investment_transactions": ("asset_id", "date", "kind", "notes",
                                "linked_transaction_id"),
    "valuations": ("asset_id", "date", "source"),
    "recurrences": ("record_type", "frequency", "start_date", "end_date",
                    "resume_date"),
}

# Generous next to anything anyone types into a budget, small enough that one
# device cannot grow the SQLite file without limit. The JSON cap covers
# `subcategories` and `template`, which are lists and dicts of unbounded size.
MAX_TEXT_LEN = 2000
MAX_JSON_LEN = 64 * 1024


class ValidationError(Exception):
    pass


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValidationError(message)


def _validate_text_fields(table: str, row: dict) -> None:
    """Type and length of everything bound to a TEXT column."""
    for field in TEXT_FIELDS.get(table, ()):
        value = row.get(field)
        if value is None:
            continue  # nullable columns; the required ones are checked below
        _require(isinstance(value, str), f"invalid {field}")
        _require(len(value) <= MAX_TEXT_LEN, f"{field} too long")
    for field in JSON_FIELDS.get(table, ()):
        if field in row:
            _require(len(json.dumps(row[field], default=str)) <= MAX_JSON_LEN,
                     f"{field} too long")


def _require_present_text(table: str, row: dict, fields: tuple) -> None:
    """TEXT NOT NULL columns whose DEFAULT the upsert never reaches.

    _upsert names every column explicitly and binds row.get(field), so a field
    the client left out arrives as NULL rather than as "absent" — and the column
    default only applies to an INSERT that omits the column, which this one
    never does. NULL into NOT NULL raises IntegrityError inside the batch loop:
    the same 500-that-discards-the-batch _validate_text_fields exists to stop.
    """
    for field in fields:
        _require(isinstance(row.get(field), str), f"missing {field}")


def validate_row(table: str, row: dict) -> None:
    _require(isinstance(row.get("id"), str) and row["id"], "missing id")
    _require(isinstance(row.get("updated_at"), str) and row["updated_at"],
             "missing updated_at")
    _require(row.get("deleted") in (0, 1), "invalid deleted flag")

    if row.get("deleted") == 1:
        return  # tombstones only need identity + timestamp

    _validate_text_fields(table, row)

    if table == "users":
        _require(bool(str(row.get("name", "")).strip()), "missing name")
        return

    if table == "categories":
        _require(bool(str(row.get("name", "")).strip()), "missing name")
        _require(isinstance(row.get("sort_order"), int), "invalid sort_order")
        subs = row.get("subcategories")
        _require(isinstance(subs, list)
                 and all(isinstance(s, str) and s.strip() for s in subs)
                 and len(subs) == len(set(subs)), "invalid subcategories")
        return

    if table == "recurrences":
        _require(row.get("record_type") in ("transaction", "invoice",
                                            "contract"), "invalid record_type")
        _require(row.get("frequency") in ("weekly", "monthly", "annual"),
                 "invalid frequency")
        _require(bool(row.get("start_date")), "missing start_date")
        _require(row.get("active") in (0, 1), "invalid active flag")
        _require(isinstance(row.get("template"), dict), "invalid template")
        return

    if table == "assets":
        _require(bool(str(row.get("name", "")).strip()), "missing name")
        _require(row.get("asset_class") in ASSET_CLASSES, "invalid asset_class")
        _require(row.get("quantity_tracked") in (0, 1),
                 "invalid quantity_tracked")
        _require(row.get("closed") in (0, 1), "invalid closed flag")
        _require(isinstance(row.get("sort_order"), int), "invalid sort_order")
        _require_present_text(table, row,
                              ("symbol", "account", "user_id", "icon", "notes"))
        return

    if table == "valuations":
        _require(bool(row.get("asset_id")), "missing asset_id")
        _require(bool(row.get("date")), "missing date")
        price = row.get("unit_price_micro_cents")
        _require(isinstance(price, int) and price >= 0,
                 "invalid unit_price_micro_cents")
        _require(row.get("source") in VALUATION_SOURCES, "invalid source")
        return

    _require(isinstance(row.get("amount_cents"), int), "invalid amount_cents")

    if table == "transactions":
        _require(row.get("direction") in ("income", "expense"),
                 "invalid direction")
        _require(bool(row.get("date")), "missing date")
        # Category names are free strings: the taxonomy is user-editable and
        # offline devices may carry rows referencing names renamed elsewhere.
        _require(bool(str(row.get("category", "")).strip()),
                 "missing category")
        _require(bool(str(row.get("subcategory", "")).strip()),
                 "missing subcategory")
        shares = row.get("shares")
        _require(isinstance(shares, list) and len(shares) > 0,
                 "missing shares")
        # `s` is checked for dict-ness first: .get on anything else raises
        # AttributeError, which is a 500 rather than a rejected row.
        _require(all(isinstance(s, dict)
                     and isinstance(s.get("share_cents"), int)
                     and isinstance(s.get("user_id"), str) and s["user_id"]
                     for s in shares), "invalid share entry")
        _require(sum(s["share_cents"] for s in shares) == row["amount_cents"],
                 "shares do not sum to amount")
    elif table == "invoices":
        _require(bool(row.get("user_id")), "missing user_id")
        _require(isinstance(row.get("year"), int), "invalid year")
        _require(isinstance(row.get("number"), int) and row["number"] > 0,
                 "invalid number")
        _require(row.get("invoice_type") in ("electronic", "manual"),
                 "invalid invoice_type")
        _require(bool(row.get("issue_date")), "missing issue_date")
    elif table == "contracts":
        _require(bool(row.get("user_id")), "missing user_id")
        _require(bool(row.get("payment_date")), "missing payment_date")
    elif table == "investment_transactions":
        _require(bool(row.get("asset_id")), "missing asset_id")
        _require(bool(row.get("date")), "missing date")
        _require(row.get("kind") in INVESTMENT_KINDS, "invalid kind")
        # The direction of an operation is its `kind`, never the sign of its
        # money: a negative amount here would quietly subtract from a total
        # that is meant to be a sum of magnitudes.
        _require(row["amount_cents"] >= 0, "negative amount_cents")
        for field in ("quantity_micro", "fees_cents"):
            value = row.get(field)
            _require(isinstance(value, int) and value >= 0,
                     f"invalid {field}")
        # Whether a quantity is *required* depends on the asset being tracked
        # or single-unit, which this row does not carry and this function does
        # not get a connection to look up. That rule lives in the client.
        _require_present_text(table, row, ("notes",))


def _existing_version(conn: sqlite3.Connection, table: str, row_id: str):
    return conn.execute(
        f"SELECT updated_at, device_id FROM {table} WHERE id = ?", (row_id,)
    ).fetchone()


def _is_newer(incoming: dict, existing: sqlite3.Row) -> bool:
    incoming_key = (incoming["updated_at"], incoming.get("device_id") or "")
    existing_key = (existing["updated_at"], existing["device_id"] or "")
    return incoming_key > existing_key


def _invoice_number_conflict(conn: sqlite3.Connection, row: dict) -> bool:
    if row.get("deleted") == 1:
        return False
    hit = conn.execute(
        "SELECT id FROM invoices WHERE user_id = ? AND year = ? AND number = ?"
        " AND deleted = 0 AND id != ?",
        (row["user_id"], row["year"], row["number"], row["id"]),
    ).fetchone()
    return hit is not None


def _upsert(conn: sqlite3.Connection, table: str, row: dict, seq: int) -> None:
    fields = TABLE_FIELDS[table] + META_FIELDS
    columns = ("id",) + fields + ("server_seq",)
    json_fields = JSON_FIELDS.get(table, ())
    values = [row["id"]] + [
        json.dumps(row.get(f), ensure_ascii=False) if f in json_fields
        else row.get(f)
        for f in fields
    ] + [seq]
    placeholders = ", ".join("?" for _ in columns)
    assignments = ", ".join(f"{c} = excluded.{c}" for c in columns[1:])
    conn.execute(
        f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({placeholders})"
        f" ON CONFLICT(id) DO UPDATE SET {assignments}",
        values,
    )
    if table == "transactions":
        conn.execute("DELETE FROM transaction_shares WHERE transaction_id = ?",
                     (row["id"],))
        if row.get("deleted") != 1:
            conn.executemany(
                "INSERT INTO transaction_shares"
                " (transaction_id, user_id, share_cents) VALUES (?, ?, ?)",
                [(row["id"], s["user_id"], s["share_cents"])
                 for s in row["shares"]],
            )


def apply_changes(conn: sqlite3.Connection, changes: list) -> list:
    results = []
    for change in changes:
        table = change.get("table")
        row = change.get("row") or {}
        result = {"table": table, "id": row.get("id")}
        results.append(result)

        if table not in SYNCED_TABLES:
            result.update(status="rejected", reason="unknown table")
            continue
        try:
            validate_row(table, row)
        except ValidationError as exc:
            result.update(status="rejected", reason=str(exc))
            continue

        existing = _existing_version(conn, table, row["id"])
        if existing is not None and not _is_newer(row, existing):
            result["status"] = "stale"
            continue
        if table == "invoices" and _invoice_number_conflict(conn, row):
            result.update(status="rejected", reason="invoice_number_conflict")
            continue

        _upsert(conn, table, row, next_seq(conn))
        result["status"] = "applied"
    return results


def collect_changes(conn: sqlite3.Connection, since_seq: int) -> list:
    changes = []
    for table in SYNCED_TABLES:
        rows = conn.execute(
            f"SELECT * FROM {table} WHERE server_seq > ? ORDER BY server_seq",
            (since_seq,),
        ).fetchall()
        for db_row in rows:
            row = dict(db_row)
            if table == "transactions":
                shares = conn.execute(
                    "SELECT user_id, share_cents FROM transaction_shares"
                    " WHERE transaction_id = ?",
                    (row["id"],),
                ).fetchall()
                row["shares"] = [dict(s) for s in shares]
            for field in JSON_FIELDS.get(table, ()):
                if isinstance(row.get(field), str):
                    row[field] = json.loads(row[field])
            changes.append({"table": table, "row": row})
    changes.sort(key=lambda c: c["row"]["server_seq"])
    return changes


def handle_sync(conn: sqlite3.Connection, last_seq: int, changes: list,
                role: str = "editor") -> dict:
    if role == "editor":
        results = apply_changes(conn, changes)
        conn.commit()
    else:
        # A read-only device still pulls everything; its pushes are refused
        # without touching the database. The distinct reason lets the client
        # keep those rows pending instead of flagging them as conflicts.
        results = [{"table": c.get("table"),
                    "id": (c.get("row") or {}).get("id"),
                    "status": "rejected", "reason": "read_only"}
                   for c in changes]
    return {
        "new_seq": current_seq(conn),
        "results": results,
        "changes": collect_changes(conn, last_seq),
    }
