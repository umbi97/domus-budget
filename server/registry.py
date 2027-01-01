"""Budget registry: which budgets exist, who may open them, who is paired.

Lives in its own SQLite file (data/registry.db) next to the per-budget
databases. It holds no financial data — only names, hashed access codes and
device sessions — so it is the one file that budget data never flows into.

Access model:
  - an access code belongs to exactly one budget and carries a role, so a
    code identifies both the budget and what its holder may do. There is no
    endpoint that lists budgets: you either hold a code or you see nothing.
  - pairing a device trades a code for a long-lived opaque token. Tokens do
    not expire; they are revoked (individually, or by revoking the code they
    came from), which is what makes "take the access away" a real action.

Hashing: scrypt with a per-row salt for codes (they are short and guessable
by construction), plain sha256 for tokens (256 bits of real entropy, nothing
to guess). Standard library only — no new dependency.
"""

import hashlib
import hmac
import re
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from db import DATA_DIR, valid_budget_id

REGISTRY_PATH = DATA_DIR / "registry.db"

ROLES = ("editor", "viewer")

# Ambiguous glyphs removed: no I/O/0/1 to misread off a screen or a note.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8  # 32**8 ~ 1.1e12 combinations

SCRYPT_PARAMS = {"n": 2 ** 14, "r": 8, "p": 1, "dklen": 32}

SCHEMA = """
CREATE TABLE IF NOT EXISTS budgets (
    id          TEXT PRIMARY KEY,          -- readable slug, also the file name
    uid         TEXT NOT NULL UNIQUE,      -- globally unique, for client dedup
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS access_codes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    budget_id   TEXT NOT NULL,
    label       TEXT NOT NULL DEFAULT '',
    role        TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
    salt        BLOB NOT NULL,
    code_hash   BLOB NOT NULL,
    created_at  TEXT NOT NULL,
    revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_codes_budget ON access_codes(budget_id);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash   TEXT PRIMARY KEY,
    budget_id    TEXT NOT NULL,
    code_id      INTEGER NOT NULL,
    role         TEXT NOT NULL,
    device_id    TEXT NOT NULL DEFAULT '',
    device_name  TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_budget ON sessions(budget_id);
CREATE INDEX IF NOT EXISTS idx_sessions_code ON sessions(code_id);

-- What a shortcut on somebody's phone hands payments in with: see inbox.py. It
-- is not a session, so no other request takes it: whoever has it can add to what
-- waits on that phone, and can read neither that nor the budget. Without the
-- session it belongs to it is worth nothing, so revoking a device or a code is
-- enough, also with a version of manage.py that has never heard of this table.
CREATE TABLE IF NOT EXISTS inbox_keys (
    key_hash   TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    box        TEXT NOT NULL UNIQUE,      -- where its payments wait
    created_at TEXT NOT NULL
);

-- Settings of the server itself, not of any budget: whether price quotes are
-- fetched, and from where. It is configuration, not household data, so this
-- file is still the one budget data never flows into. It lives here rather than
-- in an environment variable so that `manage.py quotes` can report the state,
-- and BUDGET_DATA_DIR stays the only variable the project reads.
CREATE TABLE IF NOT EXISTS server_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace(
        "+00:00", "Z")


def connect() -> sqlite3.Connection:
    REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(REGISTRY_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_registry() -> None:
    conn = connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


# --- codes --------------------------------------------------------------

def normalize_code(code: str) -> str:
    """Accept what a human types: any case, with or without the dash."""
    return "".join(c for c in (code or "").upper() if c in CODE_ALPHABET)


def generate_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def format_code(code: str) -> str:
    """ABCDEFGH -> ABCD-EFGH, for reading aloud and writing down."""
    return f"{code[:4]}-{code[4:]}" if len(code) == CODE_LENGTH else code


def _hash_code(code: str, salt: bytes) -> bytes:
    return hashlib.scrypt(code.encode("utf-8"), salt=salt, **SCRYPT_PARAMS)


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:32]
    return slug.rstrip("-")


# --- budgets ------------------------------------------------------------

def create_budget(budget_id: str, name: str) -> None:
    if not valid_budget_id(budget_id):
        raise ValueError(
            f"invalid budget id {budget_id!r}: lowercase letters, digits and "
            f"dashes only, max 32 characters")
    conn = connect()
    try:
        if conn.execute("SELECT 1 FROM budgets WHERE id = ?",
                        (budget_id,)).fetchone():
            raise ValueError(f"budget {budget_id!r} already exists")
        # The slug is only unique on this server: two households can both
        # call a budget "casa". The uid is what lets a phone tell "the same
        # budget reached at a second address" from "a different budget".
        conn.execute(
            "INSERT INTO budgets (id, uid, name, created_at) VALUES (?, ?, ?, ?)",
            (budget_id, secrets.token_urlsafe(16), name.strip(), now_iso()),
        )
        conn.commit()
    finally:
        conn.close()


def list_budgets() -> list:
    conn = connect()
    try:
        return conn.execute(
            "SELECT b.*,"
            " (SELECT COUNT(*) FROM access_codes c"
            "   WHERE c.budget_id = b.id AND c.revoked_at IS NULL) AS codes,"
            " (SELECT COUNT(*) FROM sessions s WHERE s.budget_id = b.id)"
            "   AS devices"
            " FROM budgets b ORDER BY b.name"
        ).fetchall()
    finally:
        conn.close()


def get_budget(budget_id: str):
    conn = connect()
    try:
        return conn.execute("SELECT * FROM budgets WHERE id = ?",
                            (budget_id,)).fetchone()
    finally:
        conn.close()


def adopt_budget(backup: Path | None, source_id: str, budget_id: str) -> None:
    """Take on a budget that this registry does not have, out of a backup's.

    Its codes and devices come along as they were on the day, so the household
    goes on without entering a code again. The server's own settings come only
    where there are none: on a new machine, that is all of them. Without a
    registry in the backup, the budget gets an entry and needs new codes.
    """
    if backup is None:
        create_budget(budget_id, budget_id)
        return
    old = sqlite3.connect(backup)
    old.row_factory = sqlite3.Row
    conn = connect()
    try:
        budget = old.execute("SELECT * FROM budgets WHERE id = ?",
                             (source_id,)).fetchone()
        if budget is None:
            conn.close()
            create_budget(budget_id, budget_id)
            return
        _insert(conn, "budgets", {**budget, "id": budget_id})
        for code in old.execute("SELECT * FROM access_codes"
                                " WHERE budget_id = ?", (source_id,)):
            row = {**code, "budget_id": budget_id}
            old_id = row.pop("id")   # taken here already, perhaps
            new_id = _insert(conn, "access_codes", row)
            for session in old.execute("SELECT * FROM sessions"
                                       " WHERE code_id = ?", (old_id,)):
                _insert(conn, "sessions", {**session, "budget_id": budget_id,
                                           "code_id": new_id})
                for key in old.execute("SELECT * FROM inbox_keys"
                                       " WHERE token_hash = ?",
                                       (session["token_hash"],)):
                    _insert(conn, "inbox_keys", dict(key))
        for setting in old.execute("SELECT * FROM server_settings"):
            conn.execute("INSERT OR IGNORE INTO server_settings (key, value)"
                         " VALUES (?, ?)", (setting["key"], setting["value"]))
        conn.commit()
    finally:
        old.close()
        conn.close()


def _insert(conn: sqlite3.Connection, table: str, row: dict) -> int:
    marks = ", ".join("?" for _ in row)
    return conn.execute(f"INSERT INTO {table} ({', '.join(row)})"
                        f" VALUES ({marks})", tuple(row.values())).lastrowid


def rename_budget(budget_id: str, name: str) -> None:
    conn = connect()
    try:
        cur = conn.execute("UPDATE budgets SET name = ? WHERE id = ?",
                           (name.strip(), budget_id))
        if not cur.rowcount:
            raise ValueError(f"unknown budget {budget_id!r}")
        conn.commit()
    finally:
        conn.close()


# --- access codes -------------------------------------------------------

def add_code(budget_id: str, label: str, role: str) -> str:
    """Create a code and return it in the clear — the only time it exists."""
    if role not in ROLES:
        raise ValueError(f"invalid role {role!r}: one of {', '.join(ROLES)}")
    conn = connect()
    try:
        if not conn.execute("SELECT 1 FROM budgets WHERE id = ?",
                            (budget_id,)).fetchone():
            raise ValueError(f"unknown budget {budget_id!r}")
        code = generate_code()
        salt = secrets.token_bytes(16)
        conn.execute(
            "INSERT INTO access_codes"
            " (budget_id, label, role, salt, code_hash, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (budget_id, label.strip(), role, salt, _hash_code(code, salt),
             now_iso()),
        )
        conn.commit()
        return code
    finally:
        conn.close()


def list_codes(budget_id: str = None) -> list:
    conn = connect()
    try:
        sql = ("SELECT c.*,"
               " (SELECT COUNT(*) FROM sessions s WHERE s.code_id = c.id)"
               "   AS devices"
               " FROM access_codes c")
        params = ()
        if budget_id:
            sql += " WHERE c.budget_id = ?"
            params = (budget_id,)
        return conn.execute(sql + " ORDER BY c.budget_id, c.id",
                            params).fetchall()
    finally:
        conn.close()


def revoke_code(code_id: int) -> int:
    """Revoke a code and every device paired with it. Returns devices cut off."""
    conn = connect()
    try:
        cur = conn.execute(
            "UPDATE access_codes SET revoked_at = ?"
            " WHERE id = ? AND revoked_at IS NULL",
            (now_iso(), code_id),
        )
        if not cur.rowcount:
            raise ValueError(f"code {code_id} does not exist or is already "
                             f"revoked")
        dropped = conn.execute("DELETE FROM sessions WHERE code_id = ?",
                               (code_id,)).rowcount
        conn.commit()
        return dropped
    finally:
        conn.close()


def verify_code(code: str):
    """(budget_id, code_id, role) for a live code, or None.

    Scans every live code: the per-row salt makes lookup by hash impossible.
    At household scale (tens of codes) that is a fraction of a second, and it
    costs an attacker the same scan on every guess.
    """
    normalized = normalize_code(code)
    if len(normalized) != CODE_LENGTH:
        return None
    conn = connect()
    try:
        match = None
        for row in conn.execute(
            "SELECT id, budget_id, role, salt, code_hash FROM access_codes"
            " WHERE revoked_at IS NULL"
        ):
            if hmac.compare_digest(_hash_code(normalized, row["salt"]),
                                   row["code_hash"]):
                match = (row["budget_id"], row["id"], row["role"])
        return match
    finally:
        conn.close()


# --- sessions -----------------------------------------------------------

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(budget_id: str, code_id: int, role: str,
                   device_id: str = "", device_name: str = "") -> str:
    token = secrets.token_urlsafe(32)
    conn = connect()
    try:
        stamp = now_iso()
        conn.execute(
            "INSERT INTO sessions (token_hash, budget_id, code_id, role,"
            " device_id, device_name, created_at, last_seen_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (_token_hash(token), budget_id, code_id, role, device_id or "",
             (device_name or "").strip()[:60], stamp, stamp),
        )
        conn.commit()
        return token
    finally:
        conn.close()


def resolve_token(token: str):
    """Session row for a live token, or None. Also carries the budget name."""
    if not token:
        return None
    conn = connect()
    try:
        return conn.execute(
            "SELECT s.*, b.name AS budget_name, b.uid AS budget_uid"
            " FROM sessions s"
            " JOIN budgets b ON b.id = s.budget_id"
            " WHERE s.token_hash = ?",
            (_token_hash(token),),
        ).fetchone()
    finally:
        conn.close()


def touch_session(token_hash: str) -> None:
    conn = connect()
    try:
        conn.execute("UPDATE sessions SET last_seen_at = ?"
                     " WHERE token_hash = ?", (now_iso(), token_hash))
        conn.commit()
    finally:
        conn.close()


def list_sessions(budget_id: str = None) -> list:
    conn = connect()
    try:
        sql = ("SELECT s.*, c.label AS code_label FROM sessions s"
               " LEFT JOIN access_codes c ON c.id = s.code_id")
        params = ()
        if budget_id:
            sql += " WHERE s.budget_id = ?"
            params = (budget_id,)
        return conn.execute(sql + " ORDER BY s.budget_id, s.last_seen_at DESC",
                            params).fetchall()
    finally:
        conn.close()


def revoke_session(token_hash_prefix: str) -> int:
    # A prefix comparison, not a LIKE pattern. The parameter was always bound
    # safely, but under LIKE its own `%` and `_` are wildcards: a prefix of
    # "%%%%%%" passed manage.py's length check and would have matched — and
    # deleted — every session on every budget.
    conn = connect()
    try:
        cur = conn.execute(
            "DELETE FROM sessions WHERE substr(token_hash, 1, ?) = ?",
            (len(token_hash_prefix), token_hash_prefix),
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


# --- keys that only hand something in ------------------------------------

def open_inbox(token_hash: str, key: str = None, box: str = None) -> tuple:
    """(key, box) for a device, which from now on has one of each.

    A device that was given a new code has a new session, and the shortcut on it
    still has the old key: so it says what it had, and gets the same back. The
    shortcut only ever knows the key. `box` stays with the app, which is why both
    are asked for: a key that got out cannot be used to collect the payments.
    """
    conn = connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        mine = conn.execute("SELECT box FROM inbox_keys WHERE token_hash = ?",
                            (token_hash,)).fetchone()
        if key and box:
            taken = conn.execute(
                "SELECT 1 FROM inbox_keys WHERE (key_hash = ?) <> (box = ?)",
                (_token_hash(key), box)).fetchone()
            if taken:
                key = box = None
        if not (key and box):
            key = secrets.token_urlsafe(32)
            box = mine["box"] if mine else secrets.token_urlsafe(24)
        conn.execute("DELETE FROM inbox_keys WHERE token_hash = ? OR box = ?",
                     (token_hash, box))
        conn.execute("INSERT INTO inbox_keys (key_hash, token_hash, box,"
                     " created_at) VALUES (?, ?, ?, ?)",
                     (_token_hash(key), token_hash, box, now_iso()))
        conn.commit()
        return key, box
    finally:
        conn.close()


def close_inbox(token_hash: str) -> None:
    conn = connect()
    try:
        conn.execute("DELETE FROM inbox_keys WHERE token_hash = ?",
                     (token_hash,))
        conn.commit()
    finally:
        conn.close()


# A key counts for as long as its session does, and only where that may write.
_LIVE_INBOX = ("SELECT k.box FROM inbox_keys k"
               " JOIN sessions s ON s.token_hash = k.token_hash"
               " JOIN budgets b ON b.id = s.budget_id"
               " WHERE s.role = 'editor'")


def inbox_for_key(key: str) -> str | None:
    """Where what comes with this key goes, or None."""
    return _inbox("k.key_hash", _token_hash(key)) if key else None


def inbox_of(token_hash: str) -> str | None:
    """Where the payments of this device wait, or None while it has none."""
    return _inbox("k.token_hash", token_hash)


def _inbox(column: str, value: str) -> str | None:
    conn = connect()
    try:
        row = conn.execute(f"{_LIVE_INBOX} AND {column} = ?",
                           (value,)).fetchone()
        return row["box"] if row else None
    finally:
        conn.close()


def live_inboxes() -> set:
    conn = connect()
    try:
        return {row["box"] for row in conn.execute(_LIVE_INBOX)}
    finally:
        conn.close()


# --- server settings ----------------------------------------------------
# Not household data: whether this server fetches price quotes, and from where.

def get_setting(key: str, fallback=None):
    conn = connect()
    try:
        row = conn.execute(
            "SELECT value FROM server_settings WHERE key = ?", (key,)
        ).fetchone()
        return row["value"] if row else fallback
    finally:
        conn.close()


def set_setting(key: str, value: str) -> None:
    conn = connect()
    try:
        conn.execute(
            "INSERT INTO server_settings (key, value) VALUES (?, ?)"
            " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, str(value)),
        )
        conn.commit()
    finally:
        conn.close()
