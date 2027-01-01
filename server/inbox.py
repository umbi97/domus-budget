"""Payments a phone has handed in, until somebody there decides about them.

A bank tells of a card payment with a notification, and an iPhone can run a
shortcut when one arrives. The shortcut sends its text here, and DOMUS on that
same phone fetches it and asks: add it, later, or not at all. Nothing here knows
what the text means, and nothing here becomes an entry by itself.

It is a file of its own, data/inbox.db, for three reasons. No budget file and no
sync changes for it, so a version without it can take over at any time. What is
in it belongs to one phone and not to the household. And it is not worth a
backup: it is the text of a few notifications, gone as soon as they are decided.

The shortcut keeps what it could not send and sends it all again with the next
payment, until it reads RECEIVED. So the same payment can come twice, and has to
give one: see `_named`. And a refusal loses nothing, while an answer that says
RECEIVED is a promise.
"""

import hashlib
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone

import db
import registry

# What the shortcut looks for before it forgets a payment, in the languages of
# the guide. No other answer may have either word in it, in any case.
RECEIVED = "RECEIVED RICEVUTO"

# All that a phone may have kept, in one request: years of payments.
MAX_BYTES = 2 * 1024 * 1024
# A notification is a few lines. What is longer is not worth keeping whole.
MAX_TEXT_LEN = 2000
# Undecided, for one phone. Whoever has the key could otherwise fill the disk.
MOST_WAITING = 300
# How long a decided one is remembered, in case the phone sends it again.
REMEMBERED_DAYS = 30

# The line the shortcut writes after each payment.
BETWEEN = re.compile(r"^[ \t]*={3,}[ \t]*$", re.MULTILINE)

SCHEMA = """
CREATE TABLE IF NOT EXISTS payments (
    box        TEXT NOT NULL,             -- whose: registry.inbox_keys
    id         TEXT NOT NULL,
    text       TEXT NOT NULL,             -- '' once decided
    arrived_at TEXT NOT NULL,
    decided_at TEXT,
    PRIMARY KEY (box, id)
);

-- When each shortcut was last heard, also with nothing to hand in: that is how
-- somebody who has just made one can tell that it works.
CREATE TABLE IF NOT EXISTS boxes (
    box      TEXT PRIMARY KEY,
    heard_at TEXT NOT NULL
);
"""


class Full(Exception):
    """Too many are waiting already. They stay on the phone."""


def _connect() -> sqlite3.Connection:
    db.DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db.DATA_DIR / "inbox.db")
    conn.row_factory = sqlite3.Row
    # What is erased is written over, and not only marked as free.
    conn.execute("PRAGMA secure_delete = ON")
    conn.executescript(SCHEMA)
    return conn


def _named(text: str) -> list:
    """[(id, text)] of every payment in what a phone sent.

    The id comes from what it says and from how many say the same before it, so
    that sending all of it again gives the same ids, and two notifications that
    are alike to the letter are still two.
    """
    # Half of an emoji, or a zero, and SQLite would take none of it.
    clean = text.replace("\r\n", "\n").replace("\0", "").encode(
        "utf-8", "replace").decode("utf-8")
    seen = {}
    named = []
    for piece in (part.strip() for part in BETWEEN.split(clean)):
        if not piece:
            continue    # a shortcut started by hand, with no notification
        seen[piece] = place = seen.get(piece, 0) + 1
        mark = hashlib.sha256(f"{piece}\n{place}".encode()).hexdigest()[:32]
        named.append((mark, piece[:MAX_TEXT_LEN]))
    return named


def deliver(box: str, text: str) -> None:
    """Keep what a shortcut sent. Raises Full rather than keep part of it."""
    stamp = registry.now_iso()
    with closing(_connect()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("INSERT INTO boxes (box, heard_at) VALUES (?, ?)"
                     " ON CONFLICT(box) DO UPDATE SET"
                     " heard_at = excluded.heard_at", (box, stamp))
        known = {row["id"] for row in conn.execute(
            "SELECT id FROM payments WHERE box = ?", (box,))}
        new = [one for one in _named(text) if one[0] not in known]
        waiting = conn.execute(
            "SELECT COUNT(*) FROM payments WHERE box = ?"
            " AND decided_at IS NULL", (box,)).fetchone()[0]
        # However many it brings, if there is room for one: the phone cannot send
        # fewer, and refused for that it would be refused for ever.
        if new and waiting >= MOST_WAITING:
            raise Full
        conn.executemany(
            "INSERT INTO payments (box, id, text, arrived_at)"
            " VALUES (?, ?, ?, ?)",
            [(box, mark, piece, stamp) for mark, piece in new])


def exchange(box: str, decided: list) -> dict:
    """Take the phone's decisions, and say what is still waiting for one."""
    with closing(_connect()) as conn, conn:
        # Most of the times it is asked there is nothing to write.
        if decided:
            conn.executemany(
                "UPDATE payments SET text = '', decided_at = ?"
                " WHERE box = ? AND id = ? AND decided_at IS NULL",
                [(registry.now_iso(), box, mark) for mark in decided])
        rows = conn.execute(
            "SELECT id, text, arrived_at FROM payments"
            " WHERE box = ? AND decided_at IS NULL"
            " ORDER BY arrived_at, rowid", (box,)).fetchall()
        heard = conn.execute("SELECT heard_at FROM boxes WHERE box = ?",
                             (box,)).fetchone()
    return {"waiting": [{"id": row["id"], "text": row["text"],
                         "at": row["arrived_at"]} for row in rows],
            "heard_at": heard["heard_at"] if heard else None}


def tidy() -> None:
    """Forget the decided ones in time, and everything of a phone that is gone."""
    if not (db.DATA_DIR / "inbox.db").exists():
        return
    limit = datetime.now(timezone.utc) - timedelta(days=REMEMBERED_DAYS)
    with closing(_connect()) as conn, conn:
        # These first and the live ones after: a phone that turns this on between
        # the two is not in the first list, and loses nothing.
        boxes = {row["box"] for row in conn.execute(
            "SELECT box FROM boxes UNION SELECT box FROM payments")}
        gone = [(box,) for box in boxes - registry.live_inboxes()]
        conn.executemany("DELETE FROM payments WHERE box = ?", gone)
        conn.executemany("DELETE FROM boxes WHERE box = ?", gone)
        conn.execute("DELETE FROM payments WHERE decided_at < ?",
                     (limit.isoformat(timespec="seconds").replace(
                         "+00:00", "Z"),))
