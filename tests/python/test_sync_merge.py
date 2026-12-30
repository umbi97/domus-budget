"""Which version of a row survives, and what one bad row may cost the others.

test_sync_validation.py asks whether a row is acceptable. This file asks what
happens next: when two devices disagree, when their clocks do, when they arrive
at the same instant, and when something in a batch cannot be stored at all. All
of it goes through handle_sync, because a rule that holds for one row and not for
the request around it is how entries have been lost.
"""

import threading
from datetime import datetime, timedelta, timezone

import pytest

import db
import sync


@pytest.fixture
def path(tmp_path):
    path = tmp_path / "home.db"
    db.init_budget_db(path)
    return path


@pytest.fixture
def conn(path):
    conn = db.get_connection(path)
    yield conn
    conn.close()


def expense(**over):
    row = {"id": "t1", "date": "2026-01-01", "amount_cents": 1000,
           "direction": "expense", "subject": "Shop", "description": "",
           "category": "Food", "subcategory": "Groceries",
           "shares": [{"user_id": "u1",
                       "share_cents": over.get("amount_cents", 1000)}],
           "device_id": "a", "created_at": "2026-01-01T10:00:00.000Z",
           "updated_at": "2026-01-01T10:00:00.000Z", "deleted": 0}
    return {**row, **over}


def invoice(**over):
    row = {"id": "f1", "user_id": "u1", "year": 2026, "number": 1,
           "invoice_type": "manual", "issue_date": "2026-01-01",
           "amount_cents": 1000, "subject": "", "payment_date": None,
           "notes": "", "device_id": "a",
           "updated_at": "2026-01-01T10:00:00.000Z", "deleted": 0}
    return {**row, **over}


def target(**over):
    row = {"id": "target::c1:2026-06", "user_id": "", "category_id": "c1",
           "month": "2026-06", "amount_cents": 40000, "device_id": "a",
           "created_at": "2026-06-01T10:00:00.000Z",
           "updated_at": "2026-06-01T10:00:00.000Z", "deleted": 0}
    return {**row, **over}


def push(conn, *rows, table="transactions", last_seq=0, generation=None):
    """From a device that knows this file, unless told which one it knows."""
    return sync.handle_sync(conn, last_seq,
                            [{"table": table, "row": r} for r in rows],
                            known_generation=(db.generation(conn)
                                              if generation is None
                                              else generation))


def ids(answer, table="transactions"):
    return [c["row"]["id"] for c in answer["changes"] if c["table"] == table]


def stored(conn, row_id="t1", table="transactions"):
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?",
                       (row_id,)).fetchone()
    return dict(row) if row else None


def statuses(answer):
    return [r["status"] for r in answer["results"]]


def iso(moment):
    return moment.strftime("%Y-%m-%dT%H:%M:%S.000Z")


# --- what a download carries ----------------------------------------------

def test_each_entry_travels_with_its_own_shares(conn):
    def split(row_id, **shares):
        return expense(id=row_id, amount_cents=sum(shares.values()), shares=[
            {"user_id": who, "share_cents": cents}
            for who, cents in shares.items()])

    entries = [split("t1", u1=700, u2=300), split("t2", u2=500),
               split("t3", u1=1, u2=2, u3=3)]
    push(conn, *entries, split("t4", u1=900))
    push(conn, expense(id="t4", deleted=1,
                       updated_at="2026-01-02T10:00:00.000Z"))

    arrived = {c["row"]["id"]: c["row"]["shares"]
               for c in push(conn)["changes"] if c["table"] == "transactions"}
    assert arrived == {**{e["id"]: e["shares"] for e in entries}, "t4": []}


# --- a device whose edit lost ---------------------------------------------

def test_a_stale_edit_is_answered_with_the_version_that_won(conn):
    push(conn, expense(amount_cents=3000, updated_at="2026-01-01T12:00:00.000Z"))
    seen = db.current_seq(conn)
    # last_seq is up to date, so without this the row would not be sent: the
    # device would drop its pending mark and keep showing its own figure.
    answer = push(conn, expense(amount_cents=2000, device_id="b",
                                updated_at="2026-01-01T11:00:00.000Z"),
                  last_seq=seen)
    assert statuses(answer) == ["stale"]
    assert [c["row"]["amount_cents"] for c in answer["changes"]] == [3000]
    assert answer["changes"][0]["row"]["shares"] == [
        {"user_id": "u1", "share_cents": 3000}]
    assert answer["new_seq"] == seen


def test_the_winning_version_is_sent_once(conn):
    push(conn, expense(updated_at="2026-01-01T12:00:00.000Z"))
    answer = push(conn, expense(updated_at="2026-01-01T11:00:00.000Z"))
    assert [c["row"]["id"] for c in answer["changes"]
            if c["table"] == "transactions"] == ["t1"]


# --- a file that is not the one the device knew ----------------------------

def test_a_device_that_knows_another_file_is_sent_everything(conn):
    push(conn, expense())
    seen = db.current_seq(conn)
    assert ids(push(conn, last_seq=seen)) == []
    answer = push(conn, last_seq=seen, generation="the-file-before")
    assert ids(answer) == ["t1"]
    assert answer["generation"] == db.generation(conn)


def test_a_file_copied_back_by_hand_is_noticed(conn):
    push(conn, expense())
    before = db.generation(conn)
    # Number 110 was given out by the file that was here, and this one has not
    # got that far.
    answer = push(conn, last_seq=db.current_seq(conn) + 10)
    assert answer["generation"] == db.generation(conn) != before
    assert ids(answer) == ["t1"]


def test_a_read_only_device_does_not_decide_that_a_file_was_replaced(conn):
    before = db.generation(conn)
    sync.handle_sync(conn, 10 ** 6, [], "viewer", before)
    assert db.generation(conn) == before


def test_an_app_from_before_1_0_is_not_sent_what_it_cannot_store(conn):
    """One row of a table it does not have, and it received nothing at all."""
    push(conn, expense())
    push(conn, {"id": "a1:2026-01-31", "asset_id": "a1", "date": "2026-01-31",
                "unit_price_micro_cents": 1, "source": "manual",
                "updated_at": "2026-01-31T10:00:00.000Z", "deleted": 0},
         table="valuations")
    push(conn, target(), table="targets")
    old_app = sync.handle_sync(conn, 0, [])
    assert ids(old_app) == ["t1"] and ids(old_app, "valuations") == []
    assert ids(old_app, "targets") == []
    # Its first exchange once updated: it has never been told a generation.
    updated = push(conn, last_seq=old_app["new_seq"], generation="")
    assert ids(updated, "valuations") == ["a1:2026-01-31"]
    assert ids(updated, "targets") == ["target::c1:2026-06"]


# --- targets ----------------------------------------------------------------

def test_two_devices_setting_the_same_target_leave_one(conn):
    push(conn, target(), table="targets")
    later = target(amount_cents=45000, device_id="b",
                   updated_at="2026-06-01T10:05:00.000Z")
    assert statuses(push(conn, later, table="targets")) == ["applied"]
    # The first again, from a device that has not heard: it lost.
    answer = push(conn, target(), table="targets")
    assert statuses(answer) == ["stale"]
    assert conn.execute("SELECT COUNT(*) FROM targets").fetchone()[0] == 1
    assert stored(conn, "target::c1:2026-06", "targets")["amount_cents"] == 45000


def test_a_target_taken_away_is_a_row_like_any_other(conn):
    """Were it deleted instead, the one before it would count again."""
    push(conn, target(), target(id="target::c1:2026-09", month="2026-09",
                                amount_cents=0), table="targets")
    sent = {c["row"]["month"]: c["row"]["amount_cents"]
            for c in sync.collect_changes(conn, 0) if c["table"] == "targets"}
    assert sent == {"2026-06": 40000, "2026-09": 0}


# --- invoice numbers -------------------------------------------------------

@pytest.mark.parametrize("freed_by", [
    {"deleted": 1}, {"number": 2}], ids=["deleted", "renumbered"])
def test_a_number_freed_later_in_the_same_request_can_be_used(conn, freed_by):
    push(conn, invoice(), table="invoices")
    answer = push(conn,
                  invoice(id="f0", updated_at="2026-01-02T10:00:00.000Z"),
                  invoice(updated_at="2026-01-02T09:00:00.000Z", **freed_by),
                  table="invoices")
    assert statuses(answer) == ["applied", "applied"]
    assert [r["id"] for r in answer["results"]] == ["f0", "f1"]
    assert "reason" not in answer["results"][0]


def test_a_number_that_stays_taken_is_still_refused(conn):
    push(conn, invoice(), table="invoices")
    answer = push(conn, invoice(id="f2"), invoice(id="f3"), table="invoices")
    assert statuses(answer) == ["rejected", "rejected"]
    assert answer["results"][0]["reason"] == "invoice_number_conflict"


# --- clocks ----------------------------------------------------------------

def test_a_time_far_in_the_future_is_brought_back_to_now(conn):
    """Otherwise nothing written with a correct clock could ever replace it."""
    future = iso(datetime.now(timezone.utc) + timedelta(days=400))
    assert statuses(push(conn, expense(updated_at=future))) == ["applied"]
    limit = iso(datetime.now(timezone.utc) + timedelta(hours=1))
    assert stored(conn)["updated_at"] < limit

    tomorrow = iso(datetime.now(timezone.utc) + timedelta(days=1))
    push(conn, expense(amount_cents=2500, device_id="b", updated_at=tomorrow))
    assert stored(conn)["amount_cents"] == 2500


def test_a_correct_time_is_kept_exactly(conn):
    now = iso(datetime.now(timezone.utc))
    push(conn, expense(updated_at=now))
    assert stored(conn)["updated_at"] == now


def test_a_future_time_already_stored_can_still_be_edited(conn):
    """Rows written before this rule existed."""
    push(conn, expense())
    conn.execute("UPDATE transactions SET updated_at = '2099-01-01T00:00:00.000Z'")
    conn.commit()
    answer = push(conn, expense(amount_cents=2500,
                                updated_at="2099-01-01T00:00:00.001Z"))
    assert statuses(answer) == ["applied"]
    assert stored(conn)["updated_at"] < "2099"


@pytest.mark.parametrize("bad", ["yesterday", "9999", "2026-01-01",
                                 "2026-01-01T10:00:00+02:00", "2026-13-01T00:00:00Z"])
def test_a_time_that_cannot_be_compared_is_refused(conn, bad):
    assert statuses(push(conn, expense(updated_at=bad))) == ["rejected"]


# --- occurrences generated late, by an app from before the fix ------------

OCCURRENCE = "rent:2026-01-01"


def generated(when, **over):
    """What the old app wrote: created and updated in the same breath."""
    return expense(id=OCCURRENCE, created_at=when, updated_at=when, **over)


def test_an_old_app_generating_late_does_not_undo_a_correction(conn):
    push(conn, generated("2026-01-01T10:00:00.000Z"))
    push(conn, expense(id=OCCURRENCE, amount_cents=900,
                       created_at="2026-01-01T10:00:00.000Z",
                       updated_at="2026-01-05T10:00:00.000Z"))
    answer = push(conn, generated("2026-01-20T10:00:00.000Z", device_id="b"))
    assert statuses(answer) == ["stale"]
    assert stored(conn, OCCURRENCE)["amount_cents"] == 900


def test_an_old_app_generating_late_does_not_undo_a_deletion(conn):
    push(conn, generated("2026-01-01T10:00:00.000Z"))
    push(conn, expense(id=OCCURRENCE, deleted=1,
                       created_at="2026-01-01T10:00:00.000Z",
                       updated_at="2026-01-05T10:00:00.000Z"))
    push(conn, generated("2026-01-20T10:00:00.000Z", device_id="b"))
    assert stored(conn, OCCURRENCE)["deleted"] == 1


def test_an_edited_occurrence_is_still_an_edit(conn):
    push(conn, generated("2026-01-01T10:00:00.000Z"))
    # Generated on its own by another device, then corrected there.
    answer = push(conn, expense(id=OCCURRENCE, amount_cents=900, device_id="b",
                                created_at="2026-01-02T10:00:00.000Z",
                                updated_at="2026-01-02T10:05:00.000Z"))
    assert statuses(answer) == ["applied"]


# --- one bad row -----------------------------------------------------------

BAD_CHANGES = {
    "not an object": "nonsense",
    "no row": {"table": "transactions"},
    "a row that is not an object": {"table": "transactions", "row": ["x"]},
    "a table that is not a name": {"table": {"a": 1}, "row": expense()},
    "an id that is not text": {"table": "transactions", "row": expense(id=7)},
    "the same person twice": {"table": "transactions", "row": expense(
        shares=[{"user_id": "u1", "share_cents": 500}] * 2)},
    "an amount past 64 bits": {"table": "transactions", "row": expense(
        amount_cents=10 ** 19,
        shares=[{"user_id": "u1", "share_cents": 10 ** 19}])},
    "shares past 64 bits that cancel out": {
        "table": "transactions", "row": expense(shares=[
            {"user_id": "u1", "share_cents": 10 ** 19 + 1000},
            {"user_id": "u2", "share_cents": -10 ** 19}])},
    "an amount that is a boolean": {"table": "transactions", "row": expense(
        amount_cents=True, shares=[{"user_id": "u1", "share_cents": True}])},
    "no subject": {"table": "transactions", "row": expense(subject=None)},
    "no notes on an invoice": {"table": "invoices", "row": invoice(notes=None)},
    "no contractor": {"table": "contracts", "row": {
        "id": "c1", "user_id": "u1", "payment_date": "2026-01-01",
        "amount_cents": 1, "notes": "", "deleted": 0,
        "updated_at": "2026-01-01T10:00:00.000Z"}},
    "a day that does not exist": {"table": "transactions",
                                  "row": expense(date="2026-02-30")},
    "a date in another spelling": {"table": "transactions",
                                   "row": expense(date="20260101")},
    "a payment date that is not one": {"table": "invoices",
                                       "row": invoice(payment_date="soon")},
    "a year past 64 bits": {"table": "invoices", "row": invoice(year=10 ** 19)},
    "a creation time that is not text": {"table": "transactions",
                                         "row": expense(created_at={})},
    "a device that is not text": {"table": "transactions",
                                  "row": expense(device_id=["x"])},
    "half an emoji": {"table": "transactions",
                      "row": expense(subject="\ud83d")},
    "not a number": {"table": "recurrences", "row": {
        "id": "r1", "record_type": "transaction", "frequency": "monthly",
        "start_date": "2026-01-01", "active": 1, "deleted": 0,
        "template": {"amount_cents": float("nan")},
        "updated_at": "2026-01-01T10:00:00.000Z"}},
}


@pytest.mark.parametrize("bad", BAD_CHANGES.values(), ids=BAD_CHANGES.keys())
def test_a_bad_change_costs_only_itself(conn, bad):
    good = [{"table": "transactions", "row": expense(id=i)} for i in ("x", "y")]
    answer = sync.handle_sync(conn, 0, [good[0], bad, good[1]])
    assert statuses(answer) == ["applied", "rejected", "applied"]
    assert answer["results"][1]["reason"]
    assert stored(conn, "x") and stored(conn, "y")


def test_what_the_database_itself_refuses_costs_only_itself(conn, monkeypatch):
    """Validation is a list of what was thought of. This is the rest."""
    monkeypatch.setattr(sync, "validate_row", lambda table, row: None)
    answer = push(conn, expense(id="x"), expense(direction="sideways"),
                  expense(id="y"))
    assert statuses(answer) == ["applied", "rejected", "applied"]
    assert stored(conn) is None
    # Nothing half-written is left of it.
    shares = conn.execute("SELECT transaction_id FROM transaction_shares"
                          " ORDER BY transaction_id").fetchall()
    assert [s["transaction_id"] for s in shares] == ["x", "y"]


def test_a_database_that_cannot_be_written_is_not_the_rows_fault(conn, path):
    """Refusing the entry would tell the household it is wrong. It is not: the
    request fails, and the device tries again."""
    conn.execute("PRAGMA busy_timeout = 0")
    other = db.get_connection(path)
    other.execute("BEGIN IMMEDIATE")
    with pytest.raises(sync.sqlite3.OperationalError):
        push(conn, expense())
    other.close()


def test_a_category_without_an_icon_is_stored(conn):
    category = {"id": "c1", "name": "Hobbies", "sort_order": 0, "deleted": 0,
                "subcategories": [], "updated_at": "2026-01-01T10:00:00.000Z"}
    assert statuses(push(conn, category, table="categories")) == ["applied"]
    assert stored(conn, "c1", "categories")["icon"] == ""


def test_a_read_only_device_sending_nonsense_is_still_answered(conn):
    answer = sync.handle_sync(conn, 0, ["nonsense", {"table": "users"}], "viewer")
    assert statuses(answer) == ["rejected", "rejected"]


# --- deletions -------------------------------------------------------------

@pytest.mark.parametrize("table", sync.SYNCED_TABLES)
def test_a_bare_deletion_is_stored_for_every_table(conn, table):
    """Even of a row the server never had: another device may have worked out
    the same occurrence, and sending it later must not bring it back."""
    answer = push(conn, {"id": "gone", "deleted": 1,
                         "updated_at": "2026-01-01T10:00:00.000Z"}, table=table)
    assert statuses(answer) == ["applied"]
    assert stored(conn, "gone", table)["deleted"] == 1
    assert [c["row"]["id"] for c in answer["changes"]
            if c["row"]["deleted"]] == ["gone"]


def test_deleting_keeps_what_the_entry_said(conn):
    push(conn, expense())
    push(conn, {"id": "t1", "deleted": 1, "updated_at": "2026-01-02T10:00:00.000Z"})
    row = stored(conn)
    assert (row["deleted"], row["amount_cents"], row["subject"]) == (1, 1000, "Shop")


def test_an_entry_too_large_to_store_can_still_be_deleted(conn):
    """Refused, then deleted on the device: the deletion carries the same
    figure, and must not be refused for it."""
    answer = push(conn, expense(amount_cents=10 ** 19, deleted=1))
    assert statuses(answer) == ["applied"]


def test_a_deleted_entry_can_be_restored(conn):
    push(conn, expense())
    push(conn, expense(deleted=1, updated_at="2026-01-02T10:00:00.000Z"))
    push(conn, expense(updated_at="2026-01-02T10:00:05.000Z"))
    assert stored(conn)["deleted"] == 0
    assert push(conn)["changes"][-1]["row"]["shares"] == [
        {"user_id": "u1", "share_cents": 1000}]


# --- two devices at the same instant ---------------------------------------

def test_the_newer_edit_wins_when_two_arrive_together(path, monkeypatch):
    """The older one is stopped after it has looked at what is stored and before
    it writes. Whatever the other does meanwhile, the newer version must be the
    one left."""
    looked, finished = threading.Event(), threading.Event()
    look = sync._existing_version

    def slow_look(conn, table, row_id):
        found = look(conn, table, row_id)
        if threading.current_thread().name == "older":
            looked.set()
            finished.wait(0.7)
        return found

    monkeypatch.setattr(sync, "_existing_version", slow_look)

    def send(row, done=None):
        conn = db.get_connection(path)
        try:
            push(conn, row)
        finally:
            conn.close()
            if done:
                done.set()

    older = threading.Thread(target=send, name="older", args=(
        expense(amount_cents=1000, updated_at="2026-01-01T10:00:00.000Z"),))
    older.start()
    assert looked.wait(5)
    newer = threading.Thread(target=send, args=(
        expense(amount_cents=2500, device_id="b",
                updated_at="2026-01-01T11:00:00.000Z"), finished))
    newer.start()
    older.join(10)
    newer.join(10)

    conn = db.get_connection(path)
    assert stored(conn)["amount_cents"] == 2500
    conn.close()
