"""Parts that are not equal, and apps that only know equal ones.

The rule that divides an amount is in tests/split-cases.json, which the app is
held to as well. The rest goes through handle_sync, with a device whose app can
divide an amount in any way and one whose app, on every edit, does it equally.
"""

import json
from pathlib import Path

import pytest

import db
import split
import sync

SHARED = json.loads((Path(__file__).resolve().parents[1] / "split-cases.json")
                    .read_text(encoding="utf-8"))

# What each app says it knows: nothing before 1.2, then ids for categories.
FIRST_APP, OLD_APP, APP = 1, 2, 3


@pytest.fixture
def conn(tmp_path):
    path = tmp_path / "home.db"
    db.init_budget_db(path, None)
    conn = db.get_connection(path)
    yield conn
    conn.close()


def expense(minute, *parts, people=("ann", "bob", "cat"), **over):
    row = {"id": "t1", "date": "2026-01-01", "amount_cents": sum(parts),
           "direction": "expense", "subject": "Shop", "description": "",
           "category_id": "", "category": "Food",
           "subcategory_id": "", "subcategory": "Groceries",
           "shares": [{"user_id": person, "share_cents": part}
                      for person, part in zip(people, parts)],
           "device_id": "a", "created_at": "2026-01-01T10:00:00.000Z",
           "updated_at": f"2026-01-01T10:{minute:02d}:00.000Z", "deleted": 0}
    return {**row, **over}


def push(conn, row, app=APP, table="transactions"):
    """What a device sends, from one that has seen everything so far."""
    answer = sync.handle_sync(
        conn, db.current_seq(conn), [{"table": table, "row": row}],
        known_generation=db.generation(conn), row_format=app)
    assert [r["status"] for r in answer["results"]] == ["applied"]
    return answer


def parts(row):
    return {share["user_id"]: share["share_cents"] for share in row["shares"]}


def stored(conn):
    [change] = sync._load(conn, "transactions", "id = ?", "t1")
    return change["row"]


@pytest.mark.parametrize("case", SHARED["cases"], ids=lambda case: case["it"])
def test_the_rule(case):
    assert split.split_by(case["cents"], case["weights"]) == case["shares"]


@pytest.mark.parametrize("app", (FIRST_APP, OLD_APP))
def test_a_correction_from_an_old_app_keeps_the_parts(conn, app):
    push(conn, expense(0, 7000, 3000))
    # A word of the description, and every part is equal again.
    push(conn, expense(1, 5000, 5000, description="with Dana"), app)
    assert parts(stored(conn)) == {"ann": 7000, "bob": 3000}
    assert stored(conn)["description"] == "with Dana"


def test_an_amount_corrected_in_an_old_app_is_divided_in_proportion(conn):
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, 2501, 2500), OLD_APP)
    assert parts(stored(conn)) == {"ann": 3501, "bob": 1500}
    assert stored(conn)["amount_cents"] == 5001


def test_the_old_app_is_told_the_parts_that_were_kept(conn):
    push(conn, expense(0, 7000, 3000))
    answer = push(conn, expense(1, 5000, 5000), OLD_APP)
    [change] = answer["changes"]
    assert parts(change["row"]) == {"ann": 7000, "bob": 3000}


def test_an_expense_becomes_a_refund_in_the_same_parts(conn):
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, -1000, -1000), OLD_APP)
    assert parts(stored(conn)) == {"ann": -1400, "bob": -600}


def test_a_refund_corrected_in_an_old_app_keeps_its_parts(conn):
    push(conn, expense(0, -7000, -3000))
    push(conn, expense(1, -2501, -2500), OLD_APP)
    assert parts(stored(conn)) == {"ann": -3501, "bob": -1500}


def test_the_new_app_can_make_the_parts_equal(conn):
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, 5000, 5000))
    assert parts(stored(conn)) == {"ann": 5000, "bob": 5000}


def test_other_people_chosen_in_an_old_app_share_equally(conn):
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, 3334, 3333, 3333), OLD_APP)
    assert parts(stored(conn)) == {"ann": 3334, "bob": 3333, "cat": 3333}
    push(conn, expense(2, 10000), OLD_APP)
    assert parts(stored(conn)) == {"ann": 10000}


def test_parts_that_were_equal_stay_equal(conn):
    # The odd cent was on the other one, which is not a proportion to keep.
    push(conn, expense(0, 500, 501))
    push(conn, expense(1, 50001, 50000), OLD_APP)
    assert parts(stored(conn)) == {"ann": 50001, "bob": 50000}


def test_an_old_app_that_did_not_divide_again_is_believed(conn):
    """Renaming a category, version 1.0 sends every entry back as it was."""
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, 7000, 3000, category="Groceries"), FIRST_APP)
    assert parts(stored(conn)) == {"ann": 7000, "bob": 3000}
    push(conn, expense(2, 6000, 4000), FIRST_APP)
    assert parts(stored(conn)) == {"ann": 6000, "bob": 4000}


def test_an_entry_can_be_deleted_and_brought_back_by_an_old_app(conn):
    push(conn, expense(0, 7000, 3000))
    push(conn, expense(1, 7000, 3000, deleted=1), OLD_APP)
    push(conn, expense(2, 5000, 5000), OLD_APP)
    # Nothing is left of the parts it had.
    assert parts(stored(conn)) == {"ann": 5000, "bob": 5000}


def test_a_repetition_edited_by_an_old_app_keeps_its_proportions(conn):
    template = {"amount_cents": 1000, "direction": "expense",
                "category": "Food", "subcategory": "Groceries", "user_ids": [],
                "split": [{"user_id": "ann", "weight": 7},
                          {"user_id": "bob", "weight": 3}]}
    row = {"id": "r1", "record_type": "transaction", "frequency": "monthly",
           "start_date": "2026-01-01", "end_date": None, "resume_date": None,
           "active": 1, "template": template, "device_id": "a",
           "created_at": "2026-01-01T10:00:00.000Z",
           "updated_at": "2026-01-01T10:00:00.000Z", "deleted": 0}
    push(conn, row, table="recurrences")
    push(conn, {**row, "template": {**template, "amount_cents": 2000},
                "updated_at": "2026-01-01T10:01:00.000Z"},
         FIRST_APP, "recurrences")
    [change] = sync._load(conn, "recurrences", "id = ?", "r1")
    assert change["row"]["template"]["split"] == template["split"]
    assert change["row"]["template"]["amount_cents"] == 2000


def test_a_device_updated_to_know_parts_is_not_sent_everything_again(conn):
    """It would be, if the answer said the rows were written in another way."""
    answers = [sync.handle_sync(conn, 0, [], row_format=app)["format"]
               for app in (OLD_APP, APP, APP + 1)]
    assert answers == [2, 2, 2]
