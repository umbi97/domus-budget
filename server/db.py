"""SQLite schema, connection handling and seed data for Bilancio Familiare.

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
# another file in webapp/taxonomy/ — and listing it in the service worker's
# SHELL, since the client reads the same files as its pre-first-sync fallback.
SEED_LANGS = {path.stem for path in TAXONOMY_DIR.glob("*.json")}

# Budget ids are readable slugs and become file names: validated on creation,
# and every path is built from a registry row, never from request input.
BUDGET_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")

SYNC_COLUMNS = ("device_id", "created_at", "updated_at", "deleted")

SCHEMA = """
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
    """Create the schema and seed the categories. Idempotent."""
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA)
        conn.execute(
            "INSERT OR IGNORE INTO sync_state (key, value) VALUES ('last_seq', 0)"
        )
        _seed_categories(conn, seed_lang)
        conn.commit()
    finally:
        conn.close()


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
             json.dumps(entry.get("subcategories", []), ensure_ascii=False),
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
