"""Last-write-wins merge logic for /api/sync.

Protocol:
  request  {device_id, last_seq, generation?, format?,
            changes: [{table, row}]}
  response {new_seq, generation, format,
            results: [{table, id, status, reason?}],
            changes: [{table, row}]}   # every row with server_seq > last_seq,
                                       # and the stored version of every row
                                       # answered with 'stale'

When the generation of the file is not the one in the request, the file is not
the one the device knew, and its last_seq counts for nothing here. `changes` is
then the whole budget, and the device sends back what it has that is missing or
newer. An app from before version 1.0 sends no generation and gets neither.

`format` in a request says what the app knows. One from before version 1.2
sends none, and goes by the names of the categories: it is given no ids, and any
that come from it are ignored. See filing.py. One from before version 1.5 sends
2, and divides every entry it edits into equal parts: see split.py. In a
response it says how the rows of this server are written, which has not changed
since they have ids: an app that sees another number than last time downloads
everything again.

Merge rule: a change is applied when the row does not exist yet or when its
(updated_at, device_id) tuple is strictly greater than the stored one —
the device_id acts as a deterministic tiebreaker for identical timestamps.
Budget data is append-mostly, so plain LWW is safe here.

Each change stands on its own: one that cannot be stored is answered with
'rejected' and a reason, and the others in the request are stored regardless.
"""

import json
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone

from db import current_seq, generation, new_generation, next_seq
from filing import Shelf, file_entry, refile, settle_parts, without_ids
from split import keep_parts

# What an app knows, as it says in `format`: the first with ids for categories,
# and the first that can divide an amount into parts that are not equal.
KNOWS_IDS = 2
KNOWS_PARTS = 3

SYNCED_TABLES = ("users", "categories", "transactions", "invoices",
                 "contracts", "assets", "investment_transactions",
                 "valuations", "recurrences", "targets")

# What an app from before version 1.0 may not know. One of these rows would stop
# everything after it from arriving, so such an app is not sent any. It gets
# them all once it is updated: its first exchange is then a complete one.
UNKNOWN_BEFORE_1_0 = ("assets", "investment_transactions", "valuations",
                      "targets")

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
        "category_id", "category", "subcategory_id", "subcategory",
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
    "targets": ("user_id", "category_id", "month", "amount_cents"),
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
                     "category_id", "category", "subcategory_id",
                     "subcategory"),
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
    "targets": ("user_id", "category_id", "month"),
}

# Every TEXT field above that holds a day, as yyyy-mm-dd.
DATE_FIELDS = {
    "transactions": ("date",),
    "invoices": ("issue_date", "payment_date"),
    "contracts": ("payment_date",),
    "investment_transactions": ("date",),
    "valuations": ("date",),
    "recurrences": ("start_date", "end_date", "resume_date"),
}

# The largest integer that survives a trip through JSON into JavaScript. SQLite
# would take more, but the devices could not read it back.
MAX_INT = 2 ** 53 - 1

DAY_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
MONTH_RE = re.compile(r"\d{4}-(0[1-9]|1[0-2])")
# What Date.toISOString() and the seeding code write. Timestamps are compared
# as text, so one in another spelling would compare as nonsense.
TIMESTAMP_RE = re.compile(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{1,6})?Z")

# How far ahead of this machine a device's clock may run before the times it
# sends are brought back: see _no_later_than_now.
CLOCK_TOLERANCE = timedelta(minutes=10)

# Generous next to anything anyone types into a budget, small enough that one
# device cannot grow the SQLite file without limit. The JSON cap covers
# `subcategories` and `template`, which are lists and dicts of unbounded size.
MAX_TEXT_LEN = 2000
# The id of a subcategory can hold the id of its category and a name.
MAX_PART_ID_LEN = 2 * MAX_TEXT_LEN + 1
MAX_JSON_LEN = 64 * 1024


class ValidationError(Exception):
    pass


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValidationError(message)


def _is_int(value, minimum: int = -MAX_INT) -> bool:
    # True and False are ints in Python, and would be stored as 1 and 0.
    return (isinstance(value, int) and not isinstance(value, bool)
            and minimum <= value <= MAX_INT)


def _is_text(value) -> bool:
    if not isinstance(value, str):
        return False
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        return False  # half of a surrogate pair: legal in JSON, in UTF-8 not
    return True


def _is_day(value: str) -> bool:
    if not DAY_RE.fullmatch(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _is_timestamp(value) -> bool:
    match = TIMESTAMP_RE.fullmatch(value) if isinstance(value, str) else None
    if not match:
        return False
    try:
        datetime.fromisoformat(match.group(1))
    except ValueError:
        return False
    return True


def _validate_text_fields(table: str, row: dict) -> None:
    """Type, length and, for days, meaning of everything bound to TEXT."""
    for field in TEXT_FIELDS.get(table, ()):
        value = row.get(field)
        if value is None:
            continue  # nullable columns; the required ones are checked below
        _require(_is_text(value), f"invalid {field}")
        limit = MAX_PART_ID_LEN if field == "subcategory_id" else MAX_TEXT_LEN
        _require(len(value) <= limit, f"{field} too long")
    for field in DATE_FIELDS.get(table, ()):
        if row.get(field):  # absent ones too: whether they may be, see below
            _require(_is_day(row[field]), f"invalid {field}")
    for field in JSON_FIELDS.get(table, ()):
        if field in row:
            try:
                # NaN is accepted by Python's parser and refused by every
                # other: stored, it would break the answer to each device.
                text = json.dumps(row[field], allow_nan=False)
            except ValueError:
                raise ValidationError(f"invalid {field}")
            _require(len(text) <= MAX_JSON_LEN, f"{field} too long")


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


def _validate_parts(parts) -> None:
    """Subcategories with their ids. Absent from an app that has none."""
    if parts is None:
        return
    _require(isinstance(parts, list)
             and all(isinstance(part, dict)
                     and _is_text(part.get("id")) and part["id"]
                     and len(part["id"]) <= MAX_PART_ID_LEN
                     and _is_text(part.get("name")) for part in parts)
             and len(parts) == len({part["id"] for part in parts}),
             "invalid parts")


def validate_row(table: str, row: dict) -> None:
    _require(_is_text(row.get("id")) and row["id"], "missing id")
    _require(len(row["id"]) <= MAX_TEXT_LEN, "id too long")
    _require(bool(row.get("updated_at")), "missing updated_at")
    _require(_is_timestamp(row["updated_at"]), "invalid updated_at")
    _require(row.get("deleted") in (0, 1), "invalid deleted flag")
    for field in ("device_id", "created_at"):
        value = row.get(field)
        _require(value is None or _is_text(value) and len(value) <= MAX_TEXT_LEN,
                 f"invalid {field}")

    if row.get("deleted") == 1:
        return  # tombstones only need identity + timestamp

    _validate_text_fields(table, row)

    if table == "users":
        _require(bool(str(row.get("name", "")).strip()), "missing name")
        return

    if table == "categories":
        _require(bool(str(row.get("name", "")).strip()), "missing name")
        _require(_is_int(row.get("sort_order")), "invalid sort_order")
        subs = row.get("subcategories")
        _require(isinstance(subs, list)
                 and all(_is_text(s) and s.strip() for s in subs)
                 and len(subs) == len(set(subs)), "invalid subcategories")
        _validate_parts(row.get("parts"))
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
        _require(_is_int(row.get("sort_order")), "invalid sort_order")
        _require_present_text(table, row,
                              ("symbol", "account", "user_id", "icon", "notes"))
        return

    if table == "valuations":
        _require(bool(row.get("asset_id")), "missing asset_id")
        _require(bool(row.get("date")), "missing date")
        _require(_is_int(row.get("unit_price_micro_cents"), 0),
                 "invalid unit_price_micro_cents")
        _require(row.get("source") in VALUATION_SOURCES, "invalid source")
        return

    _require(_is_int(row.get("amount_cents")), "invalid amount_cents")

    if table == "targets":
        # 0 is a target taken away. Whether the person or the category exists is
        # not asked, as for entries: the row may be the first to arrive.
        _require(row["amount_cents"] >= 0, "negative amount_cents")
        _require_present_text(table, row, ("user_id", "category_id", "month"))
        _require(bool(MONTH_RE.fullmatch(row["month"])), "invalid month")
        return

    if table == "transactions":
        # A refund is an expense below zero: see app/src/core/kinds.js. That is
        # why the amount above may have either sign.
        _require(row.get("direction") in ("income", "expense"),
                 "invalid direction")
        _require(bool(row.get("date")), "missing date")
        # Any name will do: the entry may be from a device that has not heard
        # of a change to the categories yet, or go by one that is gone.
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
                     and _is_int(s.get("share_cents"))
                     and _is_text(s.get("user_id")) and s["user_id"]
                     for s in shares), "invalid share entry")
        _require(len({s["user_id"] for s in shares}) == len(shares),
                 "same person twice in shares")
        _require(sum(s["share_cents"] for s in shares) == row["amount_cents"],
                 "shares do not sum to amount")
        _require_present_text(table, row, ("subject", "description"))
    elif table == "invoices":
        _require(bool(row.get("user_id")), "missing user_id")
        _require(_is_int(row.get("year")), "invalid year")
        _require(_is_int(row.get("number"), 1), "invalid number")
        _require(row.get("invoice_type") in ("electronic", "manual"),
                 "invalid invoice_type")
        _require(bool(row.get("issue_date")), "missing issue_date")
        _require_present_text(table, row, ("subject", "notes"))
    elif table == "contracts":
        _require(bool(row.get("user_id")), "missing user_id")
        _require(bool(row.get("payment_date")), "missing payment_date")
        _require_present_text(table, row, ("contractor", "notes"))
    elif table == "investment_transactions":
        _require(bool(row.get("asset_id")), "missing asset_id")
        _require(bool(row.get("date")), "missing date")
        _require(row.get("kind") in INVESTMENT_KINDS, "invalid kind")
        # The direction of an operation is its `kind`, never the sign of its
        # money: a negative amount here would quietly subtract from a total
        # that is meant to be a sum of magnitudes.
        _require(row["amount_cents"] >= 0, "negative amount_cents")
        for field in ("quantity_micro", "fees_cents"):
            _require(_is_int(row.get(field), 0), f"invalid {field}")
        # Whether a quantity is *required* depends on the asset being tracked
        # or single-unit, which this row does not carry and this function does
        # not get a connection to look up. That rule lives in the client.
        _require_present_text(table, row, ("notes",))


def _existing_version(conn: sqlite3.Connection, table: str, row_id: str):
    return conn.execute(
        f"SELECT updated_at, device_id, created_at FROM {table} WHERE id = ?",
        (row_id,)
    ).fetchone()


def _is_newer(incoming: dict, existing: sqlite3.Row) -> bool:
    incoming_key = (incoming["updated_at"], incoming.get("device_id") or "")
    existing_key = (existing["updated_at"], existing["device_id"] or "")
    return incoming_key > existing_key


def _generated_again(table: str, incoming: dict, existing: sqlite3.Row) -> bool:
    """An occurrence worked out late by an app from before domus-v5.

    Those stamped a generated occurrence with the moment they generated it, so
    a phone opened after weeks sent copies newer than every correction and
    deletion made in the meantime. The current app stamps them to lose. But a
    phone runs its cached copy once more before it updates, and that one time
    is enough to undo the household's edits.

    Recognised by what an edit never looks like: it keeps the creation time of
    the row it edits, and comes later than it. Safe to delete once every device
    has been opened since the update.
    """
    if table not in ("transactions", "invoices", "contracts"):
        return False
    if ":" not in incoming["id"]:  # occurrence ids are "<recurrence>:<day>"
        return False
    created = incoming.get("created_at")
    if created == existing["created_at"] or not _is_timestamp(created):
        return False
    age = _moment(incoming["updated_at"]) - _moment(created)
    return timedelta(0) <= age < timedelta(seconds=1)


def _moment(timestamp: str) -> datetime:
    return datetime.fromisoformat(timestamp.replace("Z", "+00:00"))


def _no_later_than_now(timestamp: str) -> str:
    """The timestamp, or the latest one believable now if it is past that.

    A phone set to next year would write entries that no correct clock could
    replace until then. Brought back to about now, such an entry is ordered by
    when it arrived, which is the best this side can know. The device is sent
    the corrected row in the same answer.
    """
    limit = datetime.now(timezone.utc) + CLOCK_TOLERANCE
    text = f"{limit:%Y-%m-%dT%H:%M:%S}.{limit.microsecond // 1000:03d}Z"
    return min(timestamp, text)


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
    if table == "categories" and row.get("icon") is None:
        row = {**row, "icon": ""}  # optional to send, NOT NULL to store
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


# What a deletion of a row this server never had is stored as. Nobody reads
# these: the columns are NOT NULL, and three of them have a CHECK.
_BLANK_CHOICES = {"direction": "expense", "invoice_type": "manual",
                  "record_type": "transaction", "frequency": "monthly"}


def _blank_row(table: str) -> dict:
    blank = {field: "" if field in TEXT_FIELDS[table] else 0
             for field in TABLE_FIELDS[table]}
    blank.update({f: v for f, v in _BLANK_CHOICES.items() if f in blank})
    blank.update({f: [] for f in JSON_FIELDS.get(table, ())})
    return blank


def _delete(conn: sqlite3.Connection, table: str, row: dict, known: bool,
            seq: int) -> None:
    """Store a deletion: identity and time only, whatever else came along.

    A row already here keeps its content, so the file still says what was
    deleted. One that never got here is recorded all the same, because another
    device may have worked out the same occurrence and be about to send it.
    """
    if not known:
        _upsert(conn, table, {**_blank_row(table), **{
            f: row.get(f) for f in ("id",) + META_FIELDS}}, seq)
        return
    conn.execute(
        f"UPDATE {table} SET deleted = 1, updated_at = ?, device_id = ?,"
        " server_seq = ? WHERE id = ?",
        (row["updated_at"], row.get("device_id"), seq, row["id"]),
    )
    if table == "transactions":
        conn.execute("DELETE FROM transaction_shares WHERE transaction_id = ?",
                     (row["id"],))


# What sqlite3 raises when a value does not fit its column. OperationalError is
# deliberately not here: a full disk or a locked file says nothing about the
# row, so it fails the request and the device sends everything again.
UNSTORABLE = (sqlite3.IntegrityError, sqlite3.InterfaceError,
              sqlite3.DataError, sqlite3.ProgrammingError, OverflowError,
              ValueError, TypeError, KeyError)


def _split(change) -> tuple:
    """(table, row) of a change, whatever arrived in its place."""
    if not isinstance(change, dict):
        return None, None
    table, row = change.get("table"), change.get("row")
    return (table if _is_text(table) else None,
            row if isinstance(row, dict) else None)


def _identity(table, row) -> dict:
    """How a result names its change. Only what is safe to send back."""
    row_id = (row or {}).get("id")
    return {"table": table, "id": row_id if _is_text(row_id) else None}


NUMBER_TAKEN = "invoice_number_conflict"


def apply_changes(conn: sqlite3.Connection, changes: list,
                  row_format: int = KNOWS_PARTS) -> list:
    # Takes the write lock before reading anything. Otherwise two devices
    # syncing at the same instant could both look, both find their version to
    # be the newer one, and leave whichever wrote last.
    if changes and not conn.in_transaction:
        conn.execute("BEGIN IMMEDIATE")
    if row_format < KNOWS_IDS:
        changes = [_from_names_only(change) for change in changes]
    shelf = Shelf(conn)

    def attempt(change):
        return _attempt(conn, shelf, change, row_format)

    results = [attempt(change) for change in changes]
    # An invoice number may be freed by a change further on: the invoice that
    # had it was deleted or renumbered, and changes come in no useful order.
    waiting = [i for i, r in enumerate(results)
               if r.get("reason") == NUMBER_TAKEN]
    while waiting:
        for i in waiting:
            results[i] = attempt(changes[i])
        still = [i for i in waiting if results[i].get("reason") == NUMBER_TAKEN]
        if len(still) == len(waiting):
            break
        waiting = still
    return results


def _from_names_only(change):
    table, row = _split(change)
    if row is None:
        return change
    return {"table": table, "row": without_ids(table, row)}


def _attempt(conn: sqlite3.Connection, shelf: Shelf, change,
             row_format: int) -> dict:
    """Store one change, or say why not and leave no trace of it."""
    table, row = _split(change)
    result = _identity(table, row)
    conn.execute("SAVEPOINT change")
    try:
        result["status"] = _apply(conn, shelf, table, row, row_format)
    except ValidationError as exc:
        result.update(status="rejected", reason=str(exc))
    except UNSTORABLE as exc:
        result.update(status="rejected",
                      reason=f"cannot be stored: {type(exc).__name__}")
    if result["status"] == "rejected":
        conn.execute("ROLLBACK TO change")
        shelf.forget()
    conn.execute("RELEASE change")
    return result


def _apply(conn: sqlite3.Connection, shelf: Shelf, table, row,
           row_format: int) -> str:
    _require(table in SYNCED_TABLES, "unknown table")
    _require(row is not None, "missing row")
    validate_row(table, row)

    existing = _existing_version(conn, table, row["id"])
    if existing is not None and (not _is_newer(row, existing)
                                 or _generated_again(table, row, existing)):
        return "stale"
    if table == "invoices":
        _require(not _invoice_number_conflict(conn, row), NUMBER_TAKEN)

    row = {**row, "updated_at": _no_later_than_now(row["updated_at"])}
    if table == "categories":
        _apply_category(conn, shelf, row, existing is not None)
    elif row["deleted"] == 1:
        _delete(conn, table, row, existing is not None, next_seq(conn))
    else:
        if table in FILED_TABLES:
            stored = existing and _load(conn, table, "id = ?", row["id"])
            stored = stored[0]["row"] if stored else None
            row = file_entry(shelf, table, row, stored)
            if (table == "transactions" and stored and stored["shares"]
                    and row_format < KNOWS_PARTS):
                row = keep_parts(row, stored)
        _upsert(conn, table, row, next_seq(conn))
    return "applied"


# What is filed under a category.
FILED_TABLES = ("transactions", "recurrences")


def _apply_category(conn: sqlite3.Connection, shelf: Shelf, row: dict,
                    known: bool) -> None:
    """Store a category, and take along what is filed under it."""
    if row["deleted"] == 1:
        _delete(conn, "categories", row, known, next_seq(conn))
    else:
        row = {**row, "subcategories": settle_parts(conn, row)}
        _upsert(conn, "categories", row, next_seq(conn))
    shelf.forget()
    refile(conn, shelf, row, next_seq)


def _load(conn: sqlite3.Connection, table: str, where: str, value) -> list:
    """Stored rows as they travel: shares attached, JSON columns parsed."""
    shares = {}
    if table == "transactions":
        # In one query rather than one for each entry: a device's first
        # download has all of them, which can be many thousands.
        for share in conn.execute(
                "SELECT transaction_id, user_id, share_cents"
                " FROM transactions JOIN transaction_shares"
                f" ON transaction_id = id WHERE {where}", (value,)):
            shares.setdefault(share["transaction_id"], []).append(
                {"user_id": share["user_id"],
                 "share_cents": share["share_cents"]})
    changes = []
    for db_row in conn.execute(
            f"SELECT * FROM {table} WHERE {where} ORDER BY server_seq",
            (value,)).fetchall():
        row = dict(db_row)
        if table == "transactions":
            row["shares"] = shares.get(row["id"], [])
        for field in JSON_FIELDS.get(table, ()):
            if isinstance(row.get(field), str):
                row[field] = json.loads(row[field])
        if table == "categories":
            row["parts"] = row["subcategories"]
            row["subcategories"] = [part["name"] for part in row["parts"]]
        changes.append({"table": table, "row": row})
    return changes


def collect_changes(conn: sqlite3.Connection, since_seq: int,
                    tables: tuple = SYNCED_TABLES) -> list:
    changes = []
    for table in tables:
        changes += _load(conn, table, "server_seq > ?", since_seq)
    changes.sort(key=lambda c: c["row"]["server_seq"])
    return changes


def _winners(conn: sqlite3.Connection, results: list, changes: list) -> list:
    """The stored version of every row answered with 'stale'.

    A device told that its edit lost has to be given what won. If it had
    already pulled that version, its cursor is past it and nothing else would
    ever send it again: the device would go on showing its own.
    """
    sent = {(c["table"], c["row"]["id"]) for c in changes}
    stale = {(r["table"], r["id"]) for r in results if r["status"] == "stale"}
    return [change for table, row_id in sorted(stale - sent)
            for change in _load(conn, table, "id = ?", row_id)]


def _notice_replacement(conn: sqlite3.Connection, last_seq: int,
                        known_generation: str) -> None:
    """Start a new generation if this file is older than a device remembers.

    `manage.py restore` starts one itself. This is for a file somebody copied
    back by hand, which still carries the generation it had: a device that has
    seen number 110 is proof that a file at number 100 went back in time.
    """
    if last_seq <= current_seq(conn):
        return
    conn.execute("BEGIN IMMEDIATE")
    if generation(conn) == known_generation:  # nobody else was first
        new_generation(conn)
    conn.commit()


def handle_sync(conn: sqlite3.Connection, last_seq: int, changes: list,
                role: str = "editor", known_generation: str = None,
                row_format: int = 1) -> dict:
    if role == "editor" and known_generation == generation(conn):
        _notice_replacement(conn, last_seq, known_generation)
    current = generation(conn)
    if known_generation is None:
        tables = tuple(t for t in SYNCED_TABLES
                       if t not in UNKNOWN_BEFORE_1_0)
    else:
        tables = SYNCED_TABLES
        if known_generation != current:
            last_seq = 0

    if role == "editor":
        results = apply_changes(conn, changes, row_format)
        conn.commit()
    else:
        # A read-only device still pulls everything; its pushes are refused
        # without touching the database. The distinct reason lets the client
        # keep those rows pending instead of flagging them as conflicts.
        results = [{**_identity(*_split(c)),
                    "status": "rejected", "reason": "read_only"}
                   for c in changes]
    # Read before the changes: a row stored in between is then sent again next
    # time, where the other order would skip it.
    new_seq = current_seq(conn)
    fresh = collect_changes(conn, last_seq, tables)
    fresh = _winners(conn, results, fresh) + fresh
    if row_format < KNOWS_IDS:
        fresh = [_from_names_only(change) for change in fresh]
    return {
        "new_seq": new_seq,
        "generation": current,
        "format": KNOWS_IDS,
        "results": results,
        "changes": fresh,
    }
