"""Budget files as earlier versions of DOMUS left them.

Built with the steps those versions had, and filled the way they filled them:
taking a file of today apart would leave in it whatever a later step added.
"""

import json
import uuid

import db

INVESTMENT_TABLES = ("assets", "investment_transactions", "valuations")
STAMP = "2026-01-01T00:00:00Z"


def write(path, version: int, categories: dict = None, entries: list = (),
          templates: list = ()) -> None:
    """A file at `version` of the schema.

    0 is from before the investments, when files did not say their version.
    Categories are {name: [subcategories]}; entries and templates are pairs of
    a category and a subcategory, and get the ids t1, t2... and r1, r2...
    """
    if categories is None:
        categories = {name: entry["subcategories"]
                      for name, entry in db.load_taxonomy("en").items()}
    conn = db.get_connection(path)
    try:
        for step in db.MIGRATIONS[:max(version, 1)]:
            step(conn)
        for name, parts in categories.items():
            add_category(conn, str(uuid.uuid4()), name, parts)
        for n, (category, subcategory) in enumerate(entries, 1):
            conn.execute(
                "INSERT INTO transactions (id, date, amount_cents, direction,"
                " subject, description, category, subcategory, created_at,"
                " updated_at, deleted, server_seq) VALUES (?, '2026-01-01',"
                " 1000, 'expense', 'Shop', '', ?, ?, ?, ?, 0, ?)",
                (f"t{n}", category, subcategory, STAMP, STAMP,
                 db.next_seq(conn)))
            conn.execute("INSERT INTO transaction_shares VALUES (?, 'u1', 1000)",
                         (f"t{n}",))
        for n, (category, subcategory) in enumerate(templates, 1):
            conn.execute(
                "INSERT INTO recurrences (id, record_type, frequency,"
                " start_date, active, template, updated_at, deleted,"
                " server_seq) VALUES (?, 'transaction', 'monthly',"
                " '2026-01-01', 1, ?, ?, 0, ?)",
                (f"r{n}", json.dumps({"category": category,
                                      "subcategory": subcategory,
                                      "amount_cents": 1000}, ensure_ascii=False),
                 STAMP, db.next_seq(conn)))
        if version == 0:
            for table in INVESTMENT_TABLES:
                conn.execute(f"DROP TABLE {table}")
        conn.execute(f"PRAGMA user_version = {version}")
        conn.commit()
    finally:
        conn.close()


def add_category(conn, category_id: str, name: str, parts: list,
                 created: str = STAMP, deleted: int = 0) -> None:
    conn.execute(
        "INSERT INTO categories (id, name, subcategories, created_at,"
        " updated_at, deleted, server_seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (category_id, name, json.dumps(parts, ensure_ascii=False), created,
         STAMP, deleted, db.next_seq(conn)))
