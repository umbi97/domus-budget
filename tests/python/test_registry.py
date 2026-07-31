"""Access codes, tokens, and the revocation commands that act on them."""

import pytest


def _paired_device(reg, budget="home", role="editor", label="phone"):
    """Everything a real pairing produces: a code, then a token traded for it."""
    code = reg.add_code(budget, label, role)
    found = reg.verify_code(code)
    assert found is not None, "a freshly issued code must verify"
    budget_id, code_id, found_role = found
    token = reg.create_session(budget_id, code_id, found_role,
                               "dev-" + label, label)
    return code, token


def test_a_code_verifies_once_issued(registry_db):
    registry_db.create_budget("home", "Home")
    code = registry_db.add_code("home", "phone", "editor")
    assert registry_db.verify_code(code) == ("home", 1, "editor")


def test_a_wrong_code_does_not_verify(registry_db):
    registry_db.create_budget("home", "Home")
    registry_db.add_code("home", "phone", "editor")
    assert registry_db.verify_code("AAAAAAAA") is None


def test_the_code_is_not_stored_in_the_clear(registry_db):
    registry_db.create_budget("home", "Home")
    code = registry_db.add_code("home", "phone", "editor")
    conn = registry_db.connect()
    try:
        rows = conn.execute("SELECT * FROM access_codes").fetchall()
    finally:
        conn.close()
    assert all(code not in str(tuple(r)) for r in rows)


def test_a_token_resolves_to_its_budget_and_role(registry_db):
    registry_db.create_budget("home", "Home")
    _, token = _paired_device(registry_db, role="viewer")
    session = registry_db.resolve_token(token)
    assert session["budget_id"] == "home"
    assert session["role"] == "viewer"


def test_an_unknown_token_resolves_to_nothing(registry_db):
    registry_db.create_budget("home", "Home")
    _paired_device(registry_db)
    assert registry_db.resolve_token("not-a-real-token") is None


def test_revoking_a_device_takes_only_that_device(registry_db):
    registry_db.create_budget("home", "Home")
    registry_db.create_budget("mum", "Mum")
    _, keep = _paired_device(registry_db, "home", label="keep")
    _, drop = _paired_device(registry_db, "home", label="drop")
    _, other = _paired_device(registry_db, "mum", label="other")

    prefix = registry_db._token_hash(drop)[:12]
    assert registry_db.revoke_session(prefix) == 1

    assert registry_db.resolve_token(drop) is None
    assert registry_db.resolve_token(keep) is not None
    assert registry_db.resolve_token(other) is not None


@pytest.mark.parametrize("pattern", ["%%%%%%", "______", "%", "_a%b_"])
def test_revoking_cannot_be_turned_into_a_wildcard(registry_db, pattern):
    """The prefix used to be interpolated into a LIKE pattern, where its own
    `%` and `_` are wildcards: `manage.py revoke-device "%%%%%%"` passed the
    length check and disconnected every device on every budget."""
    registry_db.create_budget("home", "Home")
    registry_db.create_budget("mum", "Mum")
    _, a = _paired_device(registry_db, "home", label="a")
    _, b = _paired_device(registry_db, "mum", label="b")

    assert registry_db.revoke_session(pattern) == 0
    assert registry_db.resolve_token(a) is not None
    assert registry_db.resolve_token(b) is not None
