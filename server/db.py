"""SQLite schema, connection handling and seed data.

One budget = one SQLite file under data/budgets/<budget_id>.db, holding the
schema below. Budgets never share a file, so they never share a sequence
counter, an invoice-number index or a category set. Which budgets exist and
who may open them lives in a separate registry (registry.py).

The server is the authoritative replica of each budget. Every synced row
carries:
  - id          client-generated UUID (primary key)
  - device_id   device that produced the latest version
  - updated_at  ISO-8601 timestamp used for last-write-wins merging
  - deleted     soft-delete flag (0/1)
  - server_seq  monotonically increasing per-budget sequence assigned on
                apply; clients pull "everything with server_seq > last_seq"
"""

import json
import os
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
# BUDGET_DATA_DIR points the whole data directory elsewhere (sandbox / tests)
DATA_DIR = Path(os.environ.get("BUDGET_DATA_DIR", BASE_DIR / "data"))
BUDGETS_DIR = DATA_DIR / "budgets"
TAXONOMY_DIR = BASE_DIR / "webapp" / "taxonomy"
# Languages with a starting category set. Adding one is a matter of dropping
# another file in app/public/taxonomy/ and building the app, which puts it here:
# the client reads the same files as its pre-first-sync fallback.
SEED_LANGS = {path.stem for path in TAXONOMY_DIR.glob("*.json")}

# Budget ids are readable slugs and become file names: validated on creation,
# and every path is built from a registry row, never from request input.
BUDGET_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")

SYNC_COLUMNS = ("device_id", "created_at", "updated_at", "deleted")

# The tables as version 1 of the schema has them. Frozen: files written with it
# are out there, so changing a line here changes new budgets only. What comes
# next is a step of its own at the end of MIGRATIONS, further down.
SCHEMA_V1 = """
CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    device_id   TEXT,
    created_at  TEXT,
    updated_at  TEXT NOT NULL,
    deleted     INTEGER NOT NULL DEFAULT 0,
    server_seq  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_seq ON users(server_seq);

CREATE TABLE IF NOT EXISTS transactions (
    id           TEXT PRIMARY KEY,
    date         TEXT NOT NULL,               -- ISO yyyy-mm-dd
    amount_cents INTEGER NOT NULL,
    direction    TEXT NOT NULL CHECK (direction IN ('income', 'expense')),
    subject      TEXT NOT NULL DEFAULT '',
    description  TEXT NOT NULL DEFAULT '',
    category     TEXT NOT NULL,
    subcategory  TEXT NOT NULL,
    device_id    TEXT,
    created_at   TEXT,
    updated_at   TEXT NOT NULL,
    deleted      INTEGER NOT NULL DEFAULT 0,
    server_seq   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_seq ON transactions(server_seq);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);

CREATE TABLE IF NOT EXISTS transaction_shares (
    transaction_id TEXT NOT NULL,
    user_id        TEXT NOT NULL,
    share_cents    INTEGER NOT NULL,
    PRIMARY KEY (transaction_id, user_id)
);

CREATE TABLE IF NOT EXISTS invoices (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL,
    year         INTEGER NOT NULL,
    number       INTEGER NOT NULL,
    invoice_type TEXT NOT NULL CHECK (invoice_type IN ('electronic', 'manual')),
    issue_date   TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    subject      TEXT NOT NULL DEFAULT '',
    payment_date TEXT,                        -- NULL = unpaid
    notes        TEXT NOT NULL DEFAULT '',
    device_id    TEXT,
    created_at   TEXT,
    updated_at   TEXT NOT NULL,
    deleted      INTEGER NOT NULL DEFAULT 0,
    server_seq   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoices_seq ON invoices(server_seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_number
    ON invoices(user_id, year, number) WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS contracts (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL,
    payment_date TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    contractor   TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    device_id    TEXT,
    created_at   TEXT,
    updated_at   TEXT NOT NULL,
    deleted      INTEGER NOT NULL DEFAULT 0,
    server_seq   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contracts_seq ON contracts(server_seq);

-- Investments. Three tables: what is held, what was done, what it is worth.
--
-- Deliberately without CHECK constraints on `asset_class` and `kind`, unlike
-- transactions.direction. SQLite cannot alter a CHECK without rebuilding the
-- table, which is what a fourth record_type in `recurrences` would take. The
-- values are validated in sync.validate_row, which is the only door data comes
-- through anyway.
CREATE TABLE IF NOT EXISTS assets (
    id               TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    symbol           TEXT NOT NULL DEFAULT '',   -- ticker or ISIN; the quotes key
    asset_class      TEXT NOT NULL,              -- equity, etf, crypto, cash, ...
    account          TEXT NOT NULL DEFAULT '',   -- broker or bank, free text
    user_id          TEXT NOT NULL DEFAULT '',   -- '' = the household
    -- 0 for a deposit account, a passbook, a property: the position is always
    -- exactly one unit, so its unit price *is* its whole value and the cost is
    -- the sum of what was paid in. No special case in the arithmetic.
    quantity_tracked INTEGER NOT NULL DEFAULT 1,
    icon             TEXT NOT NULL DEFAULT '',
    sort_order       INTEGER NOT NULL DEFAULT 0, -- also the palette slot
    notes            TEXT NOT NULL DEFAULT '',
    closed           INTEGER NOT NULL DEFAULT 0, -- history kept, out of the total
    device_id        TEXT,
    created_at       TEXT,
    updated_at       TEXT NOT NULL,
    deleted          INTEGER NOT NULL DEFAULT 0,
    server_seq       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_seq ON assets(server_seq);

CREATE TABLE IF NOT EXISTS investment_transactions (
    id             TEXT PRIMARY KEY,
    asset_id       TEXT NOT NULL,
    date           TEXT NOT NULL,               -- ISO yyyy-mm-dd
    kind           TEXT NOT NULL,               -- buy | sell | dividend | fee
    quantity_micro INTEGER NOT NULL DEFAULT 0,  -- units x 1e6; 0 when cash-only
    amount_cents   INTEGER NOT NULL,            -- cash moved, gross, never < 0
    fees_cents     INTEGER NOT NULL DEFAULT 0,
    notes          TEXT NOT NULL DEFAULT '',
    -- The cash movement this operation was also recorded as, when the family
    -- asked for one. A pointer, not a cascade: see views/investment-form.js.
    linked_transaction_id TEXT,
    device_id      TEXT,
    created_at     TEXT,
    updated_at     TEXT NOT NULL,
    deleted        INTEGER NOT NULL DEFAULT 0,
    server_seq     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inv_tx_seq   ON investment_transactions(server_seq);
CREATE INDEX IF NOT EXISTS idx_inv_tx_asset ON investment_transactions(asset_id);
CREATE INDEX IF NOT EXISTS idx_inv_tx_date  ON investment_transactions(date);

-- Price snapshots. The id is deterministic — "<asset_id>:<date>", the same
-- trick recurrence occurrences use — so two devices that record the price of
-- the same asset on the same day offline converge under last-write-wins
-- instead of colliding. No unique index, and no conflict path to build.
CREATE TABLE IF NOT EXISTS valuations (
    id                     TEXT PRIMARY KEY,
    asset_id               TEXT NOT NULL,
    date                   TEXT NOT NULL,
    unit_price_micro_cents INTEGER NOT NULL,   -- per unit, cents x 1e6
    source                 TEXT NOT NULL DEFAULT 'manual',  -- manual | quotes
    device_id              TEXT,
    created_at             TEXT,
    updated_at             TEXT NOT NULL,
    deleted                INTEGER NOT NULL DEFAULT 0,
    server_seq             INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_valuations_seq   ON valuations(server_seq);
CREATE INDEX IF NOT EXISTS idx_valuations_asset ON valuations(asset_id, date);

CREATE TABLE IF NOT EXISTS categories (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    icon          TEXT NOT NULL DEFAULT '',
    sort_order    INTEGER NOT NULL DEFAULT 0,
    subcategories TEXT NOT NULL DEFAULT '[]',  -- JSON array of strings
    device_id     TEXT,
    created_at    TEXT,
    updated_at    TEXT NOT NULL,
    deleted       INTEGER NOT NULL DEFAULT 0,
    server_seq    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_categories_seq ON categories(server_seq);

CREATE TABLE IF NOT EXISTS recurrences (
    id           TEXT PRIMARY KEY,
    record_type  TEXT NOT NULL CHECK (record_type IN ('transaction', 'invoice', 'contract')),
    frequency    TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'annual')),
    start_date   TEXT NOT NULL,               -- first occurrence; anchors the cadence
    end_date     TEXT,                        -- NULL = open-ended
    resume_date  TEXT,                        -- set on reactivation: no back-fill before it
    active       INTEGER NOT NULL DEFAULT 1,
    template     TEXT NOT NULL,               -- JSON object with the type-specific fields
    device_id    TEXT,
    created_at   TEXT,
    updated_at   TEXT NOT NULL,
    deleted      INTEGER NOT NULL DEFAULT 0,
    server_seq   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recurrences_seq ON recurrences(server_seq);

CREATE TABLE IF NOT EXISTS sync_state (
    key   TEXT PRIMARY KEY,
    value INTEGER NOT NULL
);
"""


def valid_budget_id(budget_id: str) -> bool:
    return bool(BUDGET_ID_RE.match(budget_id or ""))


def budget_db_path(budget_id: str) -> Path:
    if not valid_budget_id(budget_id):
        raise ValueError(f"invalid budget id: {budget_id!r}")
    return BUDGETS_DIR / f"{budget_id}.db"


def get_connection(db_path: Path) -> sqlite3.Connection:
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_budget_db(db_path: Path, seed_lang: str = "en") -> None:
    """Create the tables and seed the categories. Idempotent.

    `seed_lang` None leaves the categories out: a budget about to be filled
    from a phone gets the ones the household already has.
    """
    conn = get_connection(db_path)
    try:
        upgrade_schema(conn)
        if seed_lang is not None:
            _seed_categories(conn, seed_lang)
        conn.commit()
    finally:
        conn.close()


# --- schema versions ----------------------------------------------------
# Each file says which version it is at (PRAGMA user_version), and gets the
# steps it is missing the first time it is opened. To change the schema, add a
# step at the end. Never edit one that has been released: files that already
# took it will not take it again.

class NewerDatabase(Exception):
    """The file was written by a later version of DOMUS than this one."""

    def __init__(self, version: int):
        super().__init__(
            f"this budget was written by a newer version of DOMUS (database "
            f"version {version}, this one knows {SCHEMA_VERSION}): update "
            f"DOMUS on this machine")


def _run_script(conn: sqlite3.Connection, script: str) -> None:
    """A script inside the caller's transaction: executescript commits it."""
    statement = ""
    for line in script.splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            conn.execute(statement)
            statement = ""


def _first_tables(conn: sqlite3.Connection) -> None:
    # Files from before versions were numbered are all at 0, and hold either
    # everything below or everything but the investments. Hence IF NOT EXISTS,
    # which the steps after this one have no need of.
    _run_script(conn, SCHEMA_V1)
    conn.execute(
        "INSERT OR IGNORE INTO sync_state (key, value) VALUES ('last_seq', 0)")


def _add_generation(conn: sqlite3.Connection) -> None:
    conn.execute("CREATE TABLE budget_info"
                 " (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    new_generation(conn)


def _categories_by_id(conn: sqlite3.Connection) -> None:
    """Entries say their category by id, where they used to say its name.

    Until here a name was the only link, and renaming a category rewrote it on
    every entry: at this point the names agree, and finding the ids by them is
    exact. An entry whose category is gone gets none, and keeps its names.

    The ids of the subcategories are made from what is there, not at random: a
    backup from before this step, put back later, gets the ones that the devices
    already have. No row gets a new number, because a device that learns there
    are ids asks for everything by itself: see syncOnce in app/src/core/sync.js.
    """
    for column in ("category_id", "subcategory_id"):
        conn.execute(f"ALTER TABLE transactions"
                     f" ADD COLUMN {column} TEXT NOT NULL DEFAULT ''")
    # The column held names; from here on it holds {"id", "name"}.
    for row in conn.execute(
            "SELECT id, subcategories FROM categories").fetchall():
        parts = [{"id": f"{row['id']}:{name}", "name": name}
                 for name in json.loads(row["subcategories"])]
        conn.execute("UPDATE categories SET subcategories = ? WHERE id = ?",
                     (json.dumps(parts, ensure_ascii=False), row["id"]))

    filed = {}
    for row in conn.execute(
            "SELECT id, name, subcategories FROM categories WHERE deleted = 0"
            " ORDER BY COALESCE(created_at, ''), id").fetchall():
        if row["name"] in filed:
            continue
        parts = {part["name"]: part["id"]
                 for part in json.loads(row["subcategories"])}
        filed[row["name"]] = (row["id"], parts)
        conn.execute("UPDATE transactions SET category_id = ?"
                     " WHERE category = ?", (row["id"], row["name"]))
        for name, part in parts.items():
            conn.execute("UPDATE transactions SET subcategory_id = ?"
                         " WHERE category_id = ? AND subcategory = ?",
                         (part, row["id"], name))
    # Only the live ones: a deleted one may hold no template to speak of. And
    # what is inside a template was never checked, so it may be anything.
    for row in conn.execute(
            "SELECT id, template FROM recurrences"
            " WHERE deleted = 0 AND record_type = 'transaction'").fetchall():
        template = json.loads(row["template"])
        category, parts = filed.get(str(template.get("category")), ("", {}))
        template.update(category_id=category, subcategory_id=parts.get(
            str(template.get("subcategory")), ""))
        conn.execute("UPDATE recurrences SET template = ? WHERE id = ?",
                     (json.dumps(template, ensure_ascii=False), row["id"]))


def _add_targets(conn: sqlite3.Connection) -> None:
    """How much to spend in a month, for the household or for one person.

    A row holds from its month on, until the next one for the same person and
    category. Changing a target therefore leaves the months before as they were
    judged at the time, and 0 is how one comes to an end.
    """
    _run_script(conn, """
CREATE TABLE targets (
    id           TEXT PRIMARY KEY,  -- made of the next three: see core/targets.js
    user_id      TEXT NOT NULL,     -- '' = the household
    category_id  TEXT NOT NULL,     -- '' = everything spent
    month        TEXT NOT NULL,     -- yyyy-mm, the first it is for
    amount_cents INTEGER NOT NULL,
    device_id    TEXT,
    created_at   TEXT,
    updated_at   TEXT NOT NULL,
    deleted      INTEGER NOT NULL DEFAULT 0,
    server_seq   INTEGER NOT NULL
);
CREATE INDEX idx_targets_seq ON targets(server_seq);
""")


MIGRATIONS = (_first_tables, _add_generation, _categories_by_id, _add_targets)
SCHEMA_VERSION = len(MIGRATIONS)


def schema_version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def upgrade_schema(conn: sqlite3.Connection) -> int:
    """Bring a budget file to the current schema. Returns where it was before.

    All the missing steps or none: they share one transaction, so a file is
    never left halfway. On a file that is up to date this only reads a number,
    which is why every sync can afford to ask — and has to, because the file
    under a running server may just have been replaced with an older one.
    """
    version = schema_version(conn)
    if version == SCHEMA_VERSION:
        return version
    if version > SCHEMA_VERSION:
        raise NewerDatabase(version)
    conn.execute("BEGIN IMMEDIATE")
    try:
        # Asked again under the lock: another request may have been first.
        version = schema_version(conn)
        for step in MIGRATIONS[version:]:
            step(conn)
        if version < SCHEMA_VERSION:
            conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    return version


# --- generation ---------------------------------------------------------

def generation(conn: sqlite3.Connection) -> str:
    """Names this copy of the data, from its creation or its last restoration.

    A device asks for "everything after number 110", which means nothing to a
    file put back from a backup made at number 100. The generation is how the
    device learns that the file is not the one it knew: see handle_sync.
    """
    return conn.execute(
        "SELECT value FROM budget_info WHERE key = 'generation'"
    ).fetchone()["value"]


def new_generation(conn: sqlite3.Connection) -> None:
    conn.execute("INSERT OR REPLACE INTO budget_info (key, value)"
                 " VALUES ('generation', ?)", (uuid.uuid4().hex,))


def _seed_categories(conn: sqlite3.Connection, seed_lang: str) -> None:
    """One-time promotion of a taxonomy file to synced rows.

    Seeding happens on the server only: clients never write seed rows, they
    pull these (each carries a fresh server_seq), so every device converges
    on identical ids and timestamps by construction.

    The language chosen here only decides which starting set is written. From
    that moment categories are ordinary data — renamed by users, written into
    every transaction — so switching the app's language never touches them.
    """
    count = conn.execute("SELECT COUNT(*) AS n FROM categories").fetchone()["n"]
    if count:
        return
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    for index, (name, entry) in enumerate(load_taxonomy(seed_lang).items()):
        conn.execute(
            "INSERT INTO categories (id, name, icon, sort_order, subcategories,"
            " device_id, created_at, updated_at, deleted, server_seq)"
            " VALUES (?, ?, ?, ?, ?, 'server', ?, ?, 0, ?)",
            (str(uuid.uuid4()), name, entry.get("icon", ""), index,
             json.dumps([{"id": str(uuid.uuid4()), "name": part}
                         for part in entry.get("subcategories", [])],
                        ensure_ascii=False),
             now, now, next_seq(conn)),
        )


def load_taxonomy(lang: str = "en") -> dict:
    """Starting categories from webapp/taxonomy/<lang>.json.

    Shape: {name: {"icon": str, "subcategories": [str]}}. Seed data only —
    the synced `categories` table is the source of truth once seeded, and the
    same files serve as the client's pre-first-sync fallback.
    """
    if lang not in SEED_LANGS:
        raise ValueError(f"no starting categories for language {lang!r}: "
                         f"have {sorted(SEED_LANGS)}")
    with open(TAXONOMY_DIR / f"{lang}.json", encoding="utf-8") as fh:
        return json.load(fh)


def next_seq(conn: sqlite3.Connection) -> int:
    conn.execute("UPDATE sync_state SET value = value + 1 WHERE key = 'last_seq'")
    row = conn.execute(
        "SELECT value FROM sync_state WHERE key = 'last_seq'"
    ).fetchone()
    return row["value"]


def current_seq(conn: sqlite3.Connection) -> int:
    row = conn.execute(
        "SELECT value FROM sync_state WHERE key = 'last_seq'"
    ).fetchone()
    return row["value"] if row else 0
