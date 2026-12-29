"""Which category an entry is filed under, and what happens when one changes.

The rule itself is in tests/filing-cases.json, which the app is held to as well:
the two must agree, or a device would show one category and the server another.
The rest goes through handle_sync, as test_sync_merge.py does, with devices that
know about ids and with apps from before there were any.
"""

import json
import sqlite3
from pathlib import Path

import pytest

import db
import filing
import sync

SHARED = json.loads((Path(__file__).resolve().parents[1] / "filing-cases.json")
                    .read_text(encoding="utf-8"))

OLD_APP, APP = 1, 2


@pytest.fixture
def conn(tmp_path):
    path = tmp_path / "home.db"
    db.init_budget_db(path, None)
    conn = db.get_connection(path)
    yield conn
    conn.close()


def at(minute: int) -> str:
    return f"2026-01-01T10:{minute:02d}:00.000Z"


def category(name="Food", parts=(("gro", "Groceries"), ("bar", "Bar")),
             minute=0, **over):
    parts = [{"id": part_id, "name": part} for part_id, part in parts]
    row = {"id": "food", "name": name, "icon": "", "sort_order": 0,
           "subcategories": [part["name"] for part in parts], "parts": parts,
           "device_id": "a", "created_at": at(0), "updated_at": at(minute),
           "deleted": 0}
    return "categories", {**row, **over}


def expense(minute=0, cents=1000, **over):
    row = {"id": "t1", "date": "2026-01-01", "amount_cents": cents,
           "direction": "expense", "subject": "Shop", "description": "",
           "category_id": "food", "category": "Food",
           "subcategory_id": "gro", "subcategory": "Groceries",
           "shares": [{"user_id": "u1", "share_cents": cents}],
           "device_id": "a", "created_at": at(0), "updated_at": at(minute),
           "deleted": 0}
    return "transactions", {**row, **over}


def repetition(minute=0, **over):
    row = {"id": "r1", "record_type": "transaction", "frequency": "monthly",
           "start_date": "2026-01-01", "end_date": None, "resume_date": None,
           "active": 1, "template": {
               "category_id": "food", "category": "Food",
               "subcategory_id": "gro", "subcategory": "Groceries",
               "amount_cents": 1000},
           "device_id": "a", "created_at": at(0), "updated_at": at(minute),
           "deleted": 0}
    return "recurrences", {**row, **over}


def by_name(change):
    """The same row from an app that has never heard of ids."""
    table, row = change
    return table, filing.without_ids(table, row)


def push(conn, *changes, app=APP, last_seq=None):
    """What a device sends, from one that has seen everything so far."""
    if last_seq is None:
        last_seq = db.current_seq(conn)
    answer = sync.handle_sync(
        conn, last_seq, [{"table": t, "row": r} for t, r in changes],
        known_generation=db.generation(conn), row_format=app)
    assert not [r for r in answer["results"] if r["status"] == "rejected"]
    return answer


def filed(conn, row_id="t1"):
    return tuple(conn.execute(
        f"SELECT {', '.join(filing.LABELS)} FROM transactions WHERE id = ?",
        (row_id,)).fetchone())


def row_of(conn, table, row_id):
    [change] = sync._load(conn, table, "id = ?", row_id)
    return change["row"]


def sent(answer, table):
    return [c["row"] for c in answer["changes"] if c["table"] == table]


GROCERIES = ("food", "Food", "gro", "Groceries")


# --- the rule -------------------------------------------------------------

@pytest.mark.parametrize("case", SHARED["cases"], ids=lambda case: case["it"])
def test_the_rule(conn, case):
    for row in SHARED["categories"]:
        conn.execute(
            "INSERT INTO categories (id, name, subcategories, created_at,"
            " updated_at, deleted, server_seq) VALUES (?, ?, ?, ?, '', ?, 1)",
            (row["id"], row["name"], json.dumps(row["parts"]),
             row["created_at"], row.get("deleted", 0)))
    placed = filing.Shelf(conn).place(dict(zip(filing.LABELS, case["entry"])))
    assert [placed[field] for field in filing.LABELS] == case["placed"]


# --- a category that changes ----------------------------------------------

def test_renaming_a_category_renames_its_entries_without_editing_them(conn):
    push(conn, category(), expense(), repetition())
    seen = db.current_seq(conn)
    push(conn, category("Meals", minute=5))
    assert filed(conn) == ("food", "Meals", "gro", "Groceries")
    assert row_of(conn, "recurrences", "r1")["template"]["category"] == "Meals"
    for table, row_id in (("transactions", "t1"), ("recurrences", "r1")):
        assert row_of(conn, table, row_id)["updated_at"] == at(0)
    # Every other device is told, whichever version of the app it has.
    for app in (APP, OLD_APP):
        answer = push(conn, app=app, last_seq=seen)
        assert [r["category"] for r in sent(answer, "transactions")] \
            == ["Meals"]
        assert [r["template"]["category"] for r in sent(answer, "recurrences")] \
            == ["Meals"]


def test_renaming_a_subcategory_renames_its_entries(conn):
    push(conn, category(), expense())
    push(conn, category(parts=(("gro", "Shopping"), ("bar", "Bar")), minute=5))
    assert filed(conn) == ("food", "Food", "gro", "Shopping")


def test_a_correction_made_before_the_rename_arrives_after_it(conn):
    push(conn, category(), expense())
    push(conn, category("Meals", minute=5))
    push(conn, expense(minute=3, cents=2500))
    assert filed(conn) == ("food", "Meals", "gro", "Groceries")
    assert row_of(conn, "transactions", "t1")["amount_cents"] == 2500


def test_a_rename_that_arrives_after_a_correction_does_not_undo_it(conn):
    push(conn, category(), expense())
    push(conn, expense(minute=3, cents=2500))
    push(conn, category("Meals", minute=5))
    assert filed(conn) == ("food", "Meals", "gro", "Groceries")
    assert row_of(conn, "transactions", "t1")["amount_cents"] == 2500


def test_what_a_change_does_not_concern_is_not_sent_again(conn):
    push(conn, category(), category("Home", (("rent", "Rent"),), id="home"),
         expense(), expense(id="t2", category_id="home", category="Home",
                            subcategory_id="rent", subcategory="Rent"))
    answer = push(conn, category("Meals", minute=5))
    assert [r["id"] for r in sent(answer, "transactions")] == ["t1"]
    # An icon concerns no entry at all.
    answer = push(conn, category("Meals", minute=6, icon="🍝"))
    assert sent(answer, "transactions") == []


def test_two_categories_can_swap_names(conn):
    push(conn, category(), category("Home", (("rent", "Rent"),), id="home"),
         expense(), expense(id="t2", category_id="home", category="Home",
                            subcategory_id="rent", subcategory="Rent"))
    push(conn, category("Home", minute=5),
         category("Food", (("rent", "Rent"),), id="home", minute=5))
    assert filed(conn, "t1")[:2] == ("food", "Home")
    assert filed(conn, "t2")[:2] == ("home", "Food")


def test_entries_keep_the_names_of_a_category_that_is_deleted(conn):
    push(conn, category(), expense())
    push(conn, category(minute=5, deleted=1))
    assert filed(conn) == GROCERIES


@pytest.mark.parametrize("name", (None, 5, ["Food"], {"a": 1}, 1 << 80))
def test_a_deletion_needs_no_name_that_makes_sense(conn, name):
    push(conn, category(), expense())
    push(conn, category(minute=5, deleted=1, name=name))
    assert row_of(conn, "categories", "food")["deleted"] == 1
    assert filed(conn) == GROCERIES


def test_entries_follow_a_category_restored_with_another_name(conn):
    push(conn, category(), expense())
    push(conn, category(minute=5, deleted=1))
    push(conn, category("Meals", minute=6))
    assert filed(conn) == ("food", "Meals", "gro", "Groceries")


def test_a_new_category_takes_in_entries_left_with_its_name(conn):
    push(conn, category(), expense())
    push(conn, category(minute=5, deleted=1))
    push(conn, category(parts=(("g2", "Groceries"),), id="new", minute=6))
    assert filed(conn) == ("new", "Food", "g2", "Groceries")


def test_an_entry_may_arrive_before_its_category(conn):
    push(conn, expense(), repetition(), category("Meals"))
    assert filed(conn) == ("food", "Meals", "gro", "Groceries")
    assert row_of(conn, "recurrences", "r1")["template"]["category"] == "Meals"


def test_a_category_that_cannot_be_stored_leaves_no_trace(conn, monkeypatch):
    push(conn, category())

    def refused(conn, shelf, *_):
        shelf.place({})  # reads the categories, with the new name in them
        raise sqlite3.IntegrityError

    monkeypatch.setattr(sync, "refile", refused)
    changes = [{"table": t, "row": r} for t, r in
               (category("Meals", minute=5), expense(minute=6))]
    results = sync.apply_changes(conn, changes)
    assert [r["status"] for r in results] == ["rejected", "applied"]
    assert filed(conn) == GROCERIES


def test_what_is_inside_a_template_may_be_anything(conn):
    push(conn, category(), repetition(template={
        "category_id": 5, "category": ["Food"], "subcategory": None}))
    push(conn, category("Meals", minute=5))
    template = row_of(conn, "recurrences", "r1")["template"]
    assert template["category"] == ["Food"]


def test_repetitions_of_invoices_are_left_alone(conn):
    template = {"user_id": "u1", "amount_cents": 1000}
    push(conn, category(), repetition(record_type="invoice", template=template))
    push(conn, category("Meals", minute=5))
    assert row_of(conn, "recurrences", "r1")["template"] == template


# --- apps from before there were ids --------------------------------------

def test_an_old_app_is_given_no_ids(conn):
    push(conn, category(), expense(), repetition())
    answer = push(conn, app=OLD_APP, last_seq=0)
    assert "category_id" not in json.dumps(answer["changes"])
    [row] = sent(answer, "categories")
    assert "parts" not in row
    assert row["subcategories"] == ["Groceries", "Bar"]
    # Nor in the version that won over its own.
    answer = push(conn, by_name(expense()), app=OLD_APP)
    assert [r["status"] for r in answer["results"]] == ["stale"]
    [row] = sent(answer, "transactions")
    assert not set(filing.IDS) & set(row)


def test_an_entry_from_an_old_app_is_filed_by_its_names(conn):
    push(conn, category())
    push(conn, by_name(expense()), by_name(repetition()), app=OLD_APP)
    assert filed(conn) == GROCERIES
    template = row_of(conn, "recurrences", "r1")["template"]
    assert template["subcategory_id"] == "gro"


def test_ids_an_old_app_carried_along_are_not_believed(conn):
    """It changes the names it knows, and leaves beside them what it does not."""
    push(conn, category(), category("Home", (("rent", "Rent"),), id="home"),
         expense())
    push(conn, expense(minute=5, category="Home", subcategory="Rent"),
         category(minute=5, subcategories=["Snacks", "Bar"]), app=OLD_APP)
    assert filed(conn) == ("home", "Home", "rent", "Rent")
    parts = row_of(conn, "categories", "food")["parts"]
    assert [part["name"] for part in parts] == ["Snacks", "Bar"]
    assert parts[0]["id"] != "gro" and parts[1]["id"] == "bar"


def test_ids_beside_other_names_are_not_believed_from_anyone(conn):
    push(conn, category())
    push(conn, category(minute=5, subcategories=["Bar", "Groceries"]))
    assert row_of(conn, "categories", "food")["parts"] == [
        {"id": "bar", "name": "Bar"}, {"id": "gro", "name": "Groceries"}]


def test_a_correction_from_an_old_app_stays_in_its_category(conn):
    """Even if an older one has the same name, which is where names point."""
    push(conn, category(), expense(),
         category(id="older", created_at="2025-01-01T00:00:00.000Z"))
    push(conn, by_name(expense(minute=5, cents=2500)), app=OLD_APP)
    assert filed(conn) == GROCERIES
    assert row_of(conn, "transactions", "t1")["amount_cents"] == 2500


@pytest.mark.parametrize("category_first", (True, False))
def test_an_old_app_renames_by_rewriting_every_entry(conn, category_first):
    push(conn, category(), expense(), repetition())
    template = {"category": "Meals", "subcategory": "Shopping",
                "amount_cents": 1000}
    changes = [by_name(expense(minute=5, category="Meals",
                               subcategory="Shopping")),
               by_name(repetition(minute=5, template=template))]
    renamed = by_name(category("Meals", (("", "Shopping"), ("", "Bar")),
                               minute=5))
    push(conn, *([renamed] + changes if category_first
                 else changes + [renamed]), app=OLD_APP)
    part = row_of(conn, "categories", "food")["parts"][0]
    assert part["name"] == "Shopping"
    assert filed(conn) == ("food", "Meals", part["id"], "Shopping")
    assert row_of(conn, "recurrences", "r1")["template"] == {
        "category_id": "food", "subcategory_id": part["id"], **template}


def test_ids_survive_an_old_app_editing_the_category(conn):
    push(conn, category(), expense())
    push(conn, by_name(category(parts=(("", "Bar"), ("", "Snacks"),
                                       ("", "Groceries")), minute=5)),
         app=OLD_APP)
    parts = row_of(conn, "categories", "food")["parts"]
    assert [part["name"] for part in parts] == ["Bar", "Snacks", "Groceries"]
    assert parts[0]["id"] == "bar" and parts[2]["id"] == "gro"
    assert filed(conn) == GROCERIES
