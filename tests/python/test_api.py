"""The HTTP surface, end to end: pairing, auth, and the read-only role.

These go through the real app rather than calling the functions underneath,
because the thing worth protecting is the boundary — that a request cannot
name a budget, and that a viewer token cannot write.
"""

import pytest
from fastapi.testclient import TestClient

import db
import main
import registry


@pytest.fixture
def client(tmp_path, monkeypatch):
    # Registry and budget files both under this test's own directory, so no
    # test can see another's budgets — or the real ones.
    monkeypatch.setattr(registry, "REGISTRY_PATH", tmp_path / "registry.db")
    monkeypatch.setattr(db, "DATA_DIR", tmp_path)
    monkeypatch.setattr(db, "BUDGETS_DIR", tmp_path / "budgets")
    registry.init_registry()
    # A fresh failure counter, or an earlier test's wrong codes count here.
    main._pair_failures.clear()
    return TestClient(main.app)


def _pair(client, budget, role, name="phone"):
    """Create a budget the way manage.py does, then pair a device with it."""
    registry.create_budget(budget, budget.title())
    db.init_budget_db(db.budget_db_path(budget))
    code = registry.add_code(budget, name, role)
    res = client.post("/api/pair", json={"code": code, "device_id": name,
                                         "device_name": name})
    assert res.status_code == 200, res.text
    return res.json()["token"]


def test_health_names_the_app_so_pairing_can_check_the_address(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "app": "domus"}


def test_health_needs_no_token(client):
    assert client.get("/api/health").status_code == 200


def test_sync_without_a_token_is_refused(client):
    res = client.post("/api/sync", json={"device_id": "d", "last_seq": 0,
                                         "changes": []})
    assert res.status_code == 401


def test_sync_with_a_made_up_token_is_refused(client):
    res = client.post("/api/sync", json={"device_id": "d", "last_seq": 0,
                                         "changes": []},
                      headers={"Authorization": "Bearer nonsense"})
    assert res.status_code == 401


def test_a_bad_code_does_not_pair(client):
    registry.create_budget("home", "Home")
    registry.add_code("home", "phone", "editor")
    res = client.post("/api/pair", json={"code": "AAAAAAAA"})
    assert res.status_code == 401


def test_an_editor_can_write(client):
    token = _pair(client, "home", "editor")
    res = client.post("/api/sync", headers={"Authorization": f"Bearer {token}"},
                      json={"device_id": "d", "last_seq": 0, "changes": [
                          {"table": "users",
                           "row": {"id": "u1", "name": "Alex", "deleted": 0,
                                   "updated_at": "2026-01-01T00:00:00Z"}}]})
    assert res.status_code == 200
    assert res.json()["results"][0]["status"] == "applied"


def test_a_viewer_cannot_write(client):
    token = _pair(client, "home", "viewer")
    res = client.post("/api/sync", headers={"Authorization": f"Bearer {token}"},
                      json={"device_id": "d", "last_seq": 0, "changes": [
                          {"table": "users",
                           "row": {"id": "u1", "name": "Alex", "deleted": 0,
                                   "updated_at": "2026-01-01T00:00:00Z"}}]})
    # Refused outright, or accepted as a no-op — but the row must not land.
    if res.status_code == 200:
        assert res.json()["results"][0]["status"] != "applied"
    else:
        assert res.status_code == 403


def test_a_viewer_can_still_read(client):
    token = _pair(client, "home", "viewer")
    res = client.post("/api/sync", headers={"Authorization": f"Bearer {token}"},
                      json={"device_id": "d", "last_seq": 0, "changes": []})
    assert res.status_code == 200
    assert "changes" in res.json()


def test_quotes_need_a_token_like_everything_else(client):
    assert client.get("/api/quotes?symbols=cspx.uk").status_code == 401


def test_quotes_answer_not_implemented_while_they_are_off(client):
    """501, not 404: the app reads a 404 as "wrong address" during pairing.

    Off is the default, so this is also what every installation gets until an
    administrator decides otherwise — and no request leaves the machine.
    """
    token = _pair(client, "home", "editor")
    response = client.get("/api/quotes?symbols=cspx.uk",
                          headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 501


def test_a_token_reaches_only_its_own_budget(client):
    """There is no request field that names a budget, so this is the whole
    isolation story: what one token can see, and that it is not the other's."""
    mine = _pair(client, "home", "editor", "mine")
    theirs = _pair(client, "mum", "editor", "theirs")

    client.post("/api/sync", headers={"Authorization": f"Bearer {mine}"},
                json={"device_id": "d", "last_seq": 0, "changes": [
                    {"table": "users",
                     "row": {"id": "secret", "name": "Alex", "deleted": 0,
                             "updated_at": "2026-01-01T00:00:00Z"}}]})

    res = client.post("/api/sync", headers={"Authorization": f"Bearer {theirs}"},
                      json={"device_id": "d2", "last_seq": 0, "changes": []})
    assert res.status_code == 200
    ids = [c["row"]["id"] for c in res.json()["changes"]]
    assert "secret" not in ids


def test_a_poisoned_row_does_not_discard_the_rest_of_the_batch(client):
    """The regression that motivated the type checks: an unbindable value used
    to raise inside the loop, so the commit never happened and the good rows in
    the same request vanished with it."""
    token = _pair(client, "home", "editor")
    res = client.post("/api/sync", headers={"Authorization": f"Bearer {token}"},
                      json={"device_id": "d", "last_seq": 0, "changes": [
                          {"table": "users",
                           "row": {"id": "good", "name": "Alex", "deleted": 0,
                                   "updated_at": "2026-01-01T00:00:00Z"}},
                          {"table": "categories",
                           "row": {"id": "bad", "name": "Food", "icon": {},
                                   "sort_order": 0, "subcategories": [],
                                   "deleted": 0,
                                   "updated_at": "2026-01-01T00:00:00Z"}},
                      ]})
    assert res.status_code == 200, res.text
    by_id = {r["id"]: r for r in res.json()["results"]}
    assert by_id["good"]["status"] == "applied"
    assert by_id["bad"]["status"] != "applied"

    # And the good row really is there on the next pull.
    res2 = client.post("/api/sync", headers={"Authorization": f"Bearer {token}"},
                       json={"device_id": "other", "last_seq": 0, "changes": []})
    assert "good" in [c["row"]["id"] for c in res2.json()["changes"]]


def test_ids_go_only_to_an_app_that_says_it_knows_them(client):
    token = _pair(client, "home", "editor")
    headers = {"Authorization": f"Bearer {token}"}
    request = {"device_id": "phone", "last_seq": 0, "generation": "",
               "changes": []}

    def categories(**over):
        answer = client.post("/api/sync", headers=headers,
                             json={**request, **over}).json()
        assert answer["format"] == 2
        return [c["row"] for c in answer["changes"]
                if c["table"] == "categories"]

    assert categories() and not any("parts" in row for row in categories())
    assert all("parts" in row for row in categories(format=2))
    # One that is newer than this server still gets what it has.
    assert all("parts" in row for row in categories(format=3))


def _download(client, token, **headers):
    return client.post(
        "/api/sync", json={"device_id": "phone", "last_seq": 0, "changes": []},
        headers={"Authorization": f"Bearer {token}", **headers})


def test_a_long_reply_travels_compressed_and_says_the_same(client):
    token = _pair(client, "home", "editor")
    small = _download(client, token)
    plain = _download(client, token, **{"Accept-Encoding": "identity"})
    assert small.headers["content-encoding"] == "gzip"
    assert int(small.headers["content-length"]) < len(plain.content) / 2
    assert "content-encoding" not in plain.headers
    assert small.json() == plain.json()
    assert small.json()["changes"]


def test_what_every_reply_carries_is_still_there_when_compressed(client):
    """The headers are added around the compression, so they could get lost."""
    reply = _download(client, _pair(client, "home", "editor"),
                      Origin="http://another.server")
    assert reply.headers["access-control-allow-origin"] == "*"
    assert reply.headers["content-security-policy"] == main.CSP
    assert reply.headers["cache-control"] == "no-cache"


def test_a_file_that_has_not_changed_is_not_sent_again(client):
    first = client.get("/index.html")
    again = client.get("/index.html",
                       headers={"If-None-Match": first.headers["etag"]})
    assert (again.status_code, again.content) == (304, b"")


def test_repeated_wrong_codes_are_rate_limited(client):
    registry.create_budget("home", "Home")
    registry.add_code("home", "phone", "editor")
    codes = [f"BBBBBBB{c}" for c in "ABCDEFGH"]
    statuses = [client.post("/api/pair", json={"code": c}).status_code
                for c in codes]
    assert 429 in statuses, f"expected a 429 among {statuses}"


@pytest.mark.parametrize("path", ["/", "/js/app.js", "/sw.js"])
def test_the_app_is_never_served_without_asking_whether_it_changed(client, path):
    """With no such header a browser may reuse a file for days without asking.

    On a plain http:// LAN address there is no service worker, so this is the
    only thing that brings an update to the phone at all.
    """
    assert client.get(path).headers["cache-control"] == "no-cache"
