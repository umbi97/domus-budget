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


def asset(**over):
    row = {"id": "a1", "updated_at": "2026-01-01T00:00:00Z", "deleted": 0,
           "name": "World ETF", "symbol": "VWCE", "asset_class": "etf",
           "account": "Broker", "user_id": "", "quantity_tracked": 1,
           "icon": "📈", "sort_order": 0, "notes": "", "closed": 0}
    row.update(over)
    return row


def operation(**over):
    row = {"id": "i1", "updated_at": "2026-01-01T00:00:00Z", "deleted": 0,
           "asset_id": "a1", "date": "2026-01-01", "kind": "buy",
           "quantity_micro": 2500000, "amount_cents": 25000,
           "fees_cents": 100, "notes": "", "linked_transaction_id": None}
    row.update(over)
    return row


def valuation(**over):
    row = {"id": "a1:2026-01-31", "updated_at": "2026-01-31T00:00:00Z",
           "deleted": 0, "asset_id": "a1", "date": "2026-01-31",
           "unit_price_micro_cents": 10250000000, "source": "manual"}
    row.update(over)
    return row


def target(**over):
    row = {"id": "target::c1:2026-06", "updated_at": "2026-06-01T00:00:00Z",
           "deleted": 0, "user_id": "", "category_id": "c1",
           "month": "2026-06", "amount_cents": 40000}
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

def test_a_category_may_give_the_ids_of_its_subcategories():
    sync.validate_row("categories", category(
        parts=[{"id": "p1", "name": "Groceries"}]))


@pytest.mark.parametrize("bad", [
    "p1", {"id": "p1", "name": "Bar"}, ["p1"], [{"id": "p1"}],
    [{"name": "Bar"}], [{"id": "", "name": "Bar"}], [{"id": 1, "name": "Bar"}],
    [{"id": "p1", "name": None}], [{"id": "x" * 5000, "name": "Bar"}],
    [{"id": "p1", "name": "Bar"}, {"id": "p1", "name": "Pub"}],
])
def test_malformed_ids_of_subcategories_are_rejected(bad):
    with pytest.raises(sync.ValidationError):
        sync.validate_row("categories", category(parts=bad))


@pytest.mark.parametrize("field", ("category_id", "subcategory_id"))
def test_an_entry_may_come_without_the_ids_of_its_category(field):
    sync.validate_row("transactions", transaction(**{field: None}))
    with pytest.raises(sync.ValidationError):
        sync.validate_row("transactions", transaction(**{field: 5}))


def test_the_longest_name_a_subcategory_can_have_fits_in_its_id():
    """An id given by the upgrade holds that of the category and the name."""
    part = f"{'c' * sync.MAX_TEXT_LEN}:{'n' * sync.MAX_TEXT_LEN}"
    sync.validate_row("transactions", transaction(subcategory_id=part))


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


def test_a_refund_is_an_expense_below_zero():
    validate_row("transactions", transaction(
        amount_cents=-1001, shares=[{"user_id": "u1", "share_cents": -501},
                                    {"user_id": "u2", "share_cents": -500}]))
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(amount_cents=-1000))


def test_an_amount_that_is_not_an_integer_is_rejected():
    for bad in ["1000", 10.5, None]:
        with pytest.raises(ValidationError):
            validate_row("transactions", transaction(amount_cents=bad))


def test_a_transaction_needs_a_direction_the_app_knows():
    with pytest.raises(ValidationError):
        validate_row("transactions", transaction(direction="sideways"))


# --- investments --------------------------------------------------------

def test_the_three_investment_rows_are_accepted():
    validate_row("assets", asset())
    validate_row("investment_transactions", operation())
    validate_row("valuations", valuation())


def test_an_investment_tombstone_needs_only_identity_and_a_timestamp():
    for table in ("assets", "investment_transactions", "valuations"):
        validate_row(table, {"id": "x", "deleted": 1,
                             "updated_at": "2026-01-01T00:00:00Z"})


def test_an_asset_without_an_amount_is_still_valid():
    # validate_row falls through to an amount_cents check for anything it has
    # not returned from. `assets` and `valuations` have no such column, so a
    # branch that forgot to return would reject every row they ever send.
    validate_row("assets", asset())
    validate_row("valuations", valuation())
    assert "amount_cents" not in sync.TABLE_FIELDS["assets"]
    assert "amount_cents" not in sync.TABLE_FIELDS["valuations"]


@pytest.mark.parametrize("bad", ["shares", "ETF", "", None, 3])
def test_an_asset_class_the_app_does_not_know_is_rejected(bad):
    with pytest.raises(ValidationError):
        validate_row("assets", asset(asset_class=bad))


def test_a_single_unit_asset_is_valid():
    validate_row("assets", asset(asset_class="cash", quantity_tracked=0,
                                 symbol=""))


@pytest.mark.parametrize("field", ["quantity_tracked", "closed"])
def test_an_asset_flag_must_be_zero_or_one(field):
    for bad in [2, "1", None, True]:
        # True == 1 in Python, so it passes the membership test on purpose:
        # sqlite3 binds it as 1 and the column is an INTEGER either way.
        if bad is True:
            continue
        with pytest.raises(ValidationError):
            validate_row("assets", asset(**{field: bad}))


@pytest.mark.parametrize("field", ["symbol", "account", "user_id", "icon",
                                   "notes"])
def test_a_missing_text_column_is_rejected_rather_than_bound_as_null(field):
    # These columns are TEXT NOT NULL DEFAULT '', and _upsert names every
    # column: an omitted field arrives as NULL, and NULL into NOT NULL raises
    # IntegrityError inside the batch loop, discarding every other change.
    row = asset()
    del row[field]
    with pytest.raises(ValidationError):
        validate_row("assets", row)


@pytest.mark.parametrize("bad", ["split", "purchase", "", None])
def test_an_operation_kind_the_app_does_not_know_is_rejected(bad):
    with pytest.raises(ValidationError):
        validate_row("investment_transactions", operation(kind=bad))


def test_an_operation_carries_its_direction_in_its_kind_not_a_sign():
    # A negative amount would subtract from a total meant to be a sum of
    # magnitudes, and nothing downstream would notice.
    with pytest.raises(ValidationError):
        validate_row("investment_transactions", operation(amount_cents=-25000))
    with pytest.raises(ValidationError):
        validate_row("investment_transactions", operation(fees_cents=-100))
    with pytest.raises(ValidationError):
        validate_row("investment_transactions", operation(quantity_micro=-1))
    validate_row("investment_transactions", operation(kind="sell"))


@pytest.mark.parametrize("field", ["quantity_micro", "amount_cents",
                                   "fees_cents"])
def test_investment_figures_must_be_integers(field):
    for bad in ["1000", 10.5, None]:
        with pytest.raises(ValidationError):
            validate_row("investment_transactions", operation(**{field: bad}))


def test_a_cash_only_operation_needs_no_quantity():
    validate_row("investment_transactions",
                 operation(kind="dividend", quantity_micro=0))
    validate_row("investment_transactions",
                 operation(kind="fee", quantity_micro=0, amount_cents=500))


def test_a_link_to_a_cash_movement_is_optional():
    validate_row("investment_transactions",
                 operation(linked_transaction_id="t1"))
    validate_row("investment_transactions",
                 operation(linked_transaction_id=None))
    with pytest.raises(ValidationError):
        validate_row("investment_transactions",
                     operation(linked_transaction_id={"id": "t1"}))


def test_a_price_must_be_a_non_negative_integer():
    for bad in ["102.5", 102.5, None, -1]:
        with pytest.raises(ValidationError):
            validate_row("valuations",
                         valuation(unit_price_micro_cents=bad))
    validate_row("valuations", valuation(unit_price_micro_cents=0))


@pytest.mark.parametrize("bad", ["yahoo", "", None])
def test_a_price_declares_where_it_came_from(bad):
    # The column is NOT NULL: an omitted source would be bound as NULL.
    with pytest.raises(ValidationError):
        validate_row("valuations", valuation(source=bad))
    validate_row("valuations", valuation(source="quotes"))


# --- targets ------------------------------------------------------------

def test_a_target_for_a_category_or_a_person_or_everything_is_accepted():
    validate_row("targets", target())
    validate_row("targets", target(user_id="u1"))
    validate_row("targets", target(category_id=""))
    # Taken away, from this month on.
    validate_row("targets", target(amount_cents=0))
    validate_row("targets", {"id": "x", "deleted": 1,
                             "updated_at": "2026-01-01T00:00:00Z"})


@pytest.mark.parametrize("over", [
    {"amount_cents": -1}, {"amount_cents": 10.5}, {"amount_cents": None},
    {"amount_cents": "40000"}, {"amount_cents": 2 ** 53},
    {"month": "2026-13"}, {"month": "2026-00"}, {"month": "2026-6"},
    {"month": "2026-06-01"}, {"month": ""}, {"month": None}, {"month": 202606},
    {"user_id": None}, {"category_id": None}, {"user_id": 7},
    {"category_id": "c" * 3000}])
def test_a_target_that_would_mean_nothing_is_rejected(over):
    with pytest.raises(ValidationError):
        validate_row("targets", target(**over))


@pytest.mark.parametrize("missing", ["user_id", "category_id", "month",
                                     "amount_cents"])
def test_a_target_says_what_it_is_for(missing):
    # The columns are NOT NULL: one left out would be bound as NULL.
    row = target()
    del row[missing]
    with pytest.raises(ValidationError):
        validate_row("targets", row)


# --- the table allow-list ------------------------------------------------

def test_only_known_tables_are_syncable():
    # The table name is interpolated into SQL in _upsert, so this tuple is
    # what stands between that and injection.
    assert set(sync.SYNCED_TABLES) == set(sync.TABLE_FIELDS)
    assert "sessions" not in sync.SYNCED_TABLES
    assert "access_codes" not in sync.SYNCED_TABLES
