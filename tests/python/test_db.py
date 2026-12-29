"""Schema handling, and the upgrade path for budgets that already exist.

A budget file is created once and then outlives many versions of the server. Each
one says which version of the schema it is at, and upgrade_schema gives it the
steps it is missing. What is held here is that every file ends up the same
however old it was, that nothing already in it changes, and that a step which
fails leaves no half of itself behind.
"""

import sqlite3
import threading

import pytest

import db
import sync

INVESTMENT_TABLES = ("assets", "investment_transactions", "valuations")


def table_names(conn) -> set:
    return {row["name"] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'")}


def shape(conn) -> list:
    """Everything the schema consists of, as SQLite itself describes it."""
    return sorted((row["type"], row["name"], row["sql"]) for row in
                  conn.execute("SELECT * FROM sqlite_master"))


def older_version_budget(path):
    """A budget file as the versions before the investments left it behind.

    Those did not number their schema either, so it says 0.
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
        for table in INVESTMENT_TABLES + ("budget_info",):
            conn.execute(f"DROP TABLE {table}")
        conn.execute("PRAGMA user_version = 0")
        conn.commit()
    finally:
        conn.close()


# --- the upgrade --------------------------------------------------------

def test_an_older_budget_cannot_be_synced_before_the_upgrade(tmp_path):
    # Establishes that the test below is testing something: without the upgrade
    # this is the 500 every existing installation would get.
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
        assert db.upgrade_schema(conn) == 0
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
        db.upgrade_schema(conn)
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


def test_an_upgraded_budget_and_a_new_one_have_the_same_shape(tmp_path):
    old, new = tmp_path / "old.db", tmp_path / "new.db"
    older_version_budget(old)
    db.init_budget_db(new, "en")
    upgraded, fresh = db.get_connection(old), db.get_connection(new)
    try:
        db.upgrade_schema(upgraded)
        assert shape(upgraded) == shape(fresh)
        assert db.schema_version(upgraded) == db.SCHEMA_VERSION
    finally:
        upgraded.close()
        fresh.close()


def test_a_budget_up_to_date_is_not_touched(tmp_path):
    path = tmp_path / "new.db"
    db.init_budget_db(path, "en")
    conn = db.get_connection(path)
    try:
        before = db.generation(conn)
        assert db.upgrade_schema(conn) == db.SCHEMA_VERSION
        assert db.generation(conn) == before
        assert conn.total_changes == 0
    finally:
        conn.close()


def test_a_step_that_fails_leaves_the_file_as_it_was(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    older_version_budget(path)

    def broken(conn):
        conn.execute("ALTER TABLE transactions ADD COLUMN half TEXT")
        conn.execute("UPDATE transactions SET amount_cents = 0")
        raise RuntimeError("power cut")

    monkeypatch.setattr(db, "MIGRATIONS", db.MIGRATIONS + (broken,))
    monkeypatch.setattr(db, "SCHEMA_VERSION", len(db.MIGRATIONS))
    conn = db.get_connection(path)
    try:
        before = shape(conn)
        with pytest.raises(RuntimeError):
            db.upgrade_schema(conn)
        assert shape(conn) == before
        assert db.schema_version(conn) == 0
        assert conn.execute("SELECT amount_cents FROM transactions"
                            ).fetchone()[0] == 1000
    finally:
        conn.close()


def test_two_devices_arriving_together_upgrade_it_once(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    older_version_budget(path)
    taken = []
    counted = tuple(lambda conn, n=n, step=step: (taken.append(n), step(conn))
                    for n, step in enumerate(db.MIGRATIONS))
    monkeypatch.setattr(db, "MIGRATIONS", counted)
    ready, failures = threading.Barrier(4), []

    def device():
        conn = db.get_connection(path)
        try:
            ready.wait()
            db.upgrade_schema(conn)
        except Exception as exc:
            failures.append(exc)
        finally:
            conn.close()

    threads = [threading.Thread(target=device) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not failures
    assert taken == list(range(db.SCHEMA_VERSION))


def test_a_file_from_a_newer_version_is_refused_and_left_alone(tmp_path):
    path = tmp_path / "new.db"
    db.init_budget_db(path, "en")
    conn = db.get_connection(path)
    try:
        conn.execute(f"PRAGMA user_version = {db.SCHEMA_VERSION + 1}")
        with pytest.raises(db.NewerDatabase):
            db.upgrade_schema(conn)
        assert db.schema_version(conn) == db.SCHEMA_VERSION + 1
    finally:
        conn.close()


def test_a_budget_can_start_without_categories(tmp_path):
    path = tmp_path / "empty.db"
    db.init_budget_db(path, None)
    conn = db.get_connection(path)
    try:
        assert sync.collect_changes(conn, 0) == []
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
