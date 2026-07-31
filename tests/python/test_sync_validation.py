"""What /api/sync accepts, and what it must refuse.

The refusals matter as much as the acceptances. Every field here is bound
straight to sqlite3 by _upsert, and a value the driver cannot bind raises
InterfaceError *inside* the batch loop — an unhandled 500 that never reaches
conn.commit(), so every other change in the same request is discarded too. A
rejected row is one row; an unvalidated one costs the whole batch.
"""

import pytest

import sync
from sync import ValidationError, validate_row


def category(**over):
    row = {"id": "c1", "updated_at": "2026-01-01T00:00:00Z", "deleted": 0,
           "name": "Food", "icon": "🍎", "sort_order": 0,
           "subcategories": ["Groceries"]}
    row.update(over)
    return row


def transaction(**over):
    row = {"id": "t1", "updated_at": "2026-01-01T00:00:00Z", "deleted": 0,
           "date": "2026-01-01", "amount_cents": 1000, "direction": "expense",
           "subject": "Shop", "description": "", "category": "Food",
           "subcategory": "Groceries",
           "shares": [{"user_id": "u1", "share_cents": 1000}]}
    row.update(over)
    return row


# --- the rows a real device sends ---------------------------------------

def test_a_normal_category_is_accepted():
    validate_row("categories", category())


def test_a_normal_transaction_is_accepted():
    validate_row("transactions", transaction())


def test_a_tombstone_needs_only_identity_and_a_timestamp():
    validate_row("transactions", {"id": "t1", "deleted": 1,
                                  "updated_at": "2026-01-01T00:00:00Z"})


def test_an_emoji_icon_survives_the_length_cap():
    validate_row("categories", category(icon="👨‍👩‍👧‍👦"))


def test_a_nullable_text_field_may_be_absent_or_none():
    validate_row("categories", category(icon=None))
    row = category()
    del row["icon"]
    validate_row("categories", row)


# --- types that used to reach the sqlite3 driver -------------------------

@pytest.mark.parametrize("bad", [{}, [], 3, True, {"a": 1}])
def test_a_non_string_icon_is_rejected(bad):
    with pytest.raises(ValidationError):
        validate_row("categories", category(icon=bad))


@pytest.mark.parametrize("field", ["subject", "description", "category",
                                   "subcategory", "date"])
def test_non_string_transaction_text_is_rejected(field):
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(**{field: {"nope": 1}}))


def test_a_share_that_is_not_an_object_is_rejected():
    # .get on a string raises AttributeError, which is a 500 rather than a
    # rejected row.
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(shares=["u1"]))


def test_a_share_with_a_non_string_user_id_is_rejected():
    with pytest.raises(ValidationError):
        validate_row("transactions",
                     transaction(shares=[{"user_id": {}, "share_cents": 1000}]))


# --- size ---------------------------------------------------------------

def test_text_longer_than_the_cap_is_rejected():
    with pytest.raises(ValidationError):
        validate_row("categories", category(name="x" * (sync.MAX_TEXT_LEN + 1)))


def test_text_at_the_cap_is_accepted():
    validate_row("categories", category(name="x" * sync.MAX_TEXT_LEN))


def test_an_unbounded_subcategory_list_is_rejected():
    with pytest.raises(ValidationError):
        validate_row("categories",
                     category(subcategories=[f"s{i}" for i in range(20000)]))


# --- the money rules ----------------------------------------------------

def test_shares_must_sum_to_the_amount():
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(
            amount_cents=1000,
            shares=[{"user_id": "u1", "share_cents": 999}]))


def test_shares_split_across_people_must_still_sum():
    validate_row("transactions", transaction(
        amount_cents=100,
        shares=[{"user_id": "a", "share_cents": 34},
                {"user_id": "b", "share_cents": 33},
                {"user_id": "c", "share_cents": 33}]))


def test_an_amount_that_is_not_an_integer_is_rejected():
    for bad in ["1000", 10.5, None]:
        with pytest.raises(ValidationError):
            validate_row("transactions", transaction(amount_cents=bad))


def test_a_transaction_needs_a_direction_the_app_knows():
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(direction="sideways"))


# --- the table allow-list ------------------------------------------------

def test_only_known_tables_are_syncable():
    # The table name is interpolated into SQL in _upsert, so this tuple is
    # what stands between that and injection.
    assert set(sync.SYNCED_TABLES) == set(sync.TABLE_FIELDS)
    assert "sessions" not in sync.SYNCED_TABLES
    assert "access_codes" not in sync.SYNCED_TABLES
