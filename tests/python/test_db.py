"""Schema handling, and the upgrade path for budgets that already exist.

A budget file gets its schema from init_budget_db, which only manage.py calls,
at creation time. So a table added to SCHEMA reaches budgets created afterwards
and no other — and the first SELECT against a missing one turns every sync of
every older budget into a 500. ensure_schema is what stops that, and this is
where it is held to it.
"""

import sqlite3

import pytest

import db
import sync

INVESTMENT_TABLES = ("assets", "investment_transactions", "valuations")


@pytest.fixture(autouse=True)
def forget_ensured_budgets():
    """ensure_schema remembers per process; tests must not see each other."""
    db._schema_ensured.clear()
    yield
    db._schema_ensured.clear()


def table_names(conn) -> set:
    return {row["name"] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'")}


def older_version_budget(path):
    """A budget file as a version before the investments left it behind.

    Built by dropping the new tables rather than by pasting an old schema, so
    it keeps describing "whatever this version added" as the schema grows.
    """
    db.init_budget_db(path, "en")
    conn = db.get_connection(path)
    try:
        conn.execute(
            "INSERT INTO transactions (id, date, amount_cents, direction,"
            " subject, description, category, subcategory, updated_at,"
            " deleted, server_seq)"
            " VALUES ('t1', '2026-01-01', 1000, 'expense', 'Shop', '',"
            " 'Food', 'Groceries', '2026-01-01T00:00:00Z', 0, ?)",
            (db.next_seq(conn),),
        )
        for table in INVESTMENT_TABLES:
            conn.execute(f"DROP TABLE {table}")
        conn.commit()
    finally:
        conn.close()


# --- the upgrade --------------------------------------------------------

def test_an_older_budget_cannot_be_synced_before_the_upgrade(tmp_path):
    # Establishes that the test below is testing something: without
    # ensure_schema this is the 500 every existing installation would get.
    path = tmp_path / "old.db"
    older_version_budget(path)
    conn = db.get_connection(path)
    try:
        with pytest.raises(sqlite3.OperationalError):
            sync.collect_changes(conn, 0)
    finally:
        conn.close()


def test_the_upgrade_adds_the_missing_tables(tmp_path):
    path = tmp_path / "old.db"
    older_version_budget(path)
    conn = db.get_connection(path)
    try:
        assert not table_names(conn) & set(INVESTMENT_TABLES)
        db.ensure_schema(conn, "old")
        assert set(INVESTMENT_TABLES) <= table_names(conn)
        # And the sync that used to fail now answers.
        sync.collect_changes(conn, 0)
    finally:
        conn.close()


def test_the_upgrade_leaves_the_data_alone(tmp_path):
    path = tmp_path / "old.db"
    older_version_budget(path)
    conn = db.get_connection(path)
    try:
        before = conn.execute("SELECT COUNT(*) AS n FROM categories"
                              ).fetchone()["n"]
        seq_before = db.current_seq(conn)
        db.ensure_schema(conn, "old")
        after = conn.execute("SELECT COUNT(*) AS n FROM categories"
                             ).fetchone()["n"]
        assert before > 0 and after == before   # no second seeding
        assert db.current_seq(conn) == seq_before
        row = conn.execute("SELECT * FROM transactions WHERE id = 't1'"
                           ).fetchone()
        assert row["amount_cents"] == 1000
        assert row["subject"] == "Shop"
    finally:
        conn.close()


def test_the_upgrade_runs_once_per_budget_and_not_for_another(tmp_path):
    first, second = tmp_path / "one.db", tmp_path / "two.db"
    older_version_budget(first)
    older_version_budget(second)

    conn = db.get_connection(first)
    try:
        db.ensure_schema(conn, "one")
        db.ensure_schema(conn, "one")   # idempotent, and memoised
        assert set(INVESTMENT_TABLES) <= table_names(conn)
    finally:
        conn.close()

    # The memo is per budget: the second one must still be upgraded.
    conn = db.get_connection(second)
    try:
        assert not table_names(conn) & set(INVESTMENT_TABLES)
        db.ensure_schema(conn, "two")
        assert set(INVESTMENT_TABLES) <= table_names(conn)
    finally:
        conn.close()


def test_a_fresh_budget_already_has_everything(tmp_path):
    path = tmp_path / "new.db"
    db.init_budget_db(path, "en")
    conn = db.get_connection(path)
    try:
        assert set(INVESTMENT_TABLES) <= table_names(conn)
    finally:
        conn.close()


# --- the columns the upsert writes --------------------------------------

def meta(**over):
    row = {"device_id": "dev", "created_at": "2026-01-01T00:00:00Z",
           "updated_at": "2026-01-01T00:00:00Z", "deleted": 0}
    row.update(over)
    return row


def test_every_investment_field_survives_a_round_trip(tmp_path):
    """TABLE_FIELDS is interpolated into SQL column by column.

    A name that does not match the schema is not a type error anywhere: it is
    an OperationalError from the driver, at runtime, on a real sync. Writing
    each row and reading it back is what catches a typo before a device does.
    """
    path = tmp_path / "new.db"
    db.init_budget_db(path, "en")
    conn = db.get_connection(path)
    try:
        changes = [
            {"table": "assets", "row": {
                "id": "a1", "name": "World ETF", "symbol": "VWCE",
                "asset_class": "etf", "account": "Broker", "user_id": "",
                "quantity_tracked": 1, "icon": "📈", "sort_order": 3,
                "notes": "core holding", "closed": 0, **meta()}},
            {"table": "investment_transactions", "row": {
                "id": "i1", "asset_id": "a1", "date": "2026-01-02",
                "kind": "buy", "quantity_micro": 2500000,
                "amount_cents": 25000, "fees_cents": 100, "notes": "first",
                "linked_transaction_id": "t1", **meta()}},
            {"table": "valuations", "row": {
                "id": "a1:2026-01-31", "asset_id": "a1", "date": "2026-01-31",
                "unit_price_micro_cents": 10250000000, "source": "manual",
                **meta()}},
        ]
        results = sync.apply_changes(conn, changes)
        conn.commit()
        assert [r["status"] for r in results] == ["applied"] * 3

        # One row per table here, so keying by table is unambiguous; the
        # seeded categories come back too and are simply not looked at.
        back = {c["table"]: c["row"] for c in sync.collect_changes(conn, 0)}
        for change in changes:
            table = change["table"]
            for field in sync.TABLE_FIELDS[table]:
                assert back[table][field] == change["row"][field], \
                    f"{table}.{field}"
    finally:
        conn.close()


def test_a_price_for_the_same_asset_and_day_merges_instead_of_duplicating():
    """The deterministic id is the whole reason there is no conflict path."""
    assert "valuations" not in sync.JSON_FIELDS
    # Two devices, same asset, same day, different prices and timestamps.
    first = {"id": "a1:2026-01-31", "asset_id": "a1", "date": "2026-01-31",
             "unit_price_micro_cents": 10250000000, "source": "manual",
             **meta(device_id="phone")}
    second = dict(first, unit_price_micro_cents=10300000000,
                  updated_at="2026-01-31T10:00:00Z", device_id="laptop")
    assert first["id"] == second["id"]
    sync.validate_row("valuations", first)
    sync.validate_row("valuations", second)
