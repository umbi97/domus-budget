"""Payments handed in by a phone: who may hand them in, who sees them, and that
none is lost or doubled on the way.

The shop, the card and the bank are invented, and so are the amounts.
"""

import json
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import db
import inbox
import main
import manage
import registry

SHARED = json.loads((Path(__file__).resolve().parents[1]
                     / "notice-cases.json").read_text(encoding="utf-8"))

COFFEE = ("29 dic 2026, 14:10\nCard payment\n\n"
          "BANK: paid 2,40 EUR card XX1234 c/o BAR 0418 ROMA 29/12/26 14:10 .")
LUNCH = ("30 dic 2026, 13:02\nCard payment\n\n"
         "BANK: paid 11,00 EUR card XX1234 c/o TRATTORIA 30/12/26 13:02 .")


@pytest.fixture(autouse=True)
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(registry, "REGISTRY_PATH", tmp_path / "registry.db")
    monkeypatch.setattr(db, "DATA_DIR", tmp_path)
    monkeypatch.setattr(db, "BUDGETS_DIR", tmp_path / "budgets")
    registry.init_registry()
    return TestClient(main.app)


def budget(name="home"):
    registry.create_budget(name, name.title())
    db.init_budget_db(db.budget_db_path(name))


def pair(name="home", role="editor", label="phone"):
    code = registry.add_code(name, label, role)
    _, code_id, _ = registry.verify_code(code)
    return registry.create_session(name, code_id, role, label, label), code_id


def post(client, path, token, body):
    return client.post(path, json=body,
                       headers={"Authorization": f"Bearer {token}"})


def turn_on(client, token, **had):
    answer = post(client, "/api/inbox/key", token, {"on": True, **had})
    assert answer.status_code == 200, answer.text
    return answer.json()


def send(client, key, *payments):
    """As the shortcut writes it: a line of = after each."""
    return post(client, "/api/inbox", key,
                {"payments": "".join(f"{one}\n=====\n" for one in payments)})


def ask(client, token, *decided):
    answer = post(client, "/api/inbox/exchange", token,
                  {"decided": list(decided)})
    assert answer.status_code == 200, answer.text
    return answer.json()


def texts(answer):
    return [one["text"] for one in answer["waiting"]]


@pytest.fixture
def phone(client):
    budget()
    token, _ = pair()
    return token


# --- the way a payment goes ---------------------------------------------------

def test_a_payment_handed_in_waits_for_that_phone(client, phone):
    key = turn_on(client, phone)["key"]
    answer = send(client, key, COFFEE, LUNCH)
    assert (answer.status_code, answer.text) == (200, "RECEIVED RICEVUTO")
    assert answer.headers["content-type"].startswith("text/plain")
    assert texts(ask(client, phone)) == [COFFEE, LUNCH]


def test_sent_again_it_is_still_one(client, phone):
    """The reply got lost, so the phone kept it and sends it with the next."""
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE)
    assert send(client, key, COFFEE, LUNCH).text == inbox.RECEIVED
    waiting = ask(client, phone)["waiting"]
    assert [one["text"] for one in waiting] == [COFFEE, LUNCH]
    ask(client, phone, waiting[0]["id"])
    send(client, key, COFFEE)
    assert texts(ask(client, phone)) == [LUNCH]


def test_two_that_are_alike_are_two(client, phone):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE, COFFEE)
    assert texts(ask(client, phone)) == [COFFEE, COFFEE]
    send(client, key, COFFEE, COFFEE)
    assert len(ask(client, phone)["waiting"]) == 2


@pytest.mark.parametrize("case", SHARED["cases"],
                         ids=[one["what"] for one in SHARED["cases"]])
def test_the_ids_are_the_ones_the_app_gives(client, phone, case):
    """It can have taken the same payments from the file on the phone."""
    key = turn_on(client, phone)["key"]
    answer = post(client, "/api/inbox", key, {"payments": case["text"]})
    assert answer.text == inbox.RECEIVED
    assert [{"id": one["id"], "text": one["text"]}
            for one in ask(client, phone)["waiting"]] == case["payments"]


def test_once_decided_the_text_is_gone_and_stays_away(client, phone, tmp_path):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE, LUNCH)
    first = ask(client, phone)["waiting"][0]["id"]
    assert texts(ask(client, phone, first)) == [LUNCH]
    assert b"BAR 0418" not in (tmp_path / "inbox.db").read_bytes()
    assert b"TRATTORIA" in (tmp_path / "inbox.db").read_bytes()
    # And a decision that did not get its answer is sent once more.
    assert texts(ask(client, phone, first, "never heard of")) == [LUNCH]


def test_a_shortcut_started_by_hand_is_heard_and_brings_nothing(client, phone):
    key = turn_on(client, phone)["key"]
    assert ask(client, phone)["heard_at"] is None
    assert send(client, key, "\n\n").text == inbox.RECEIVED
    answer = ask(client, phone)
    assert answer["waiting"] == [] and answer["heard_at"]


def test_what_a_phone_can_write_does_no_harm(client, phone):
    """Refused for the way it is written, it would be refused for ever."""
    key = turn_on(client, phone)["key"]
    headers = {"Authorization": key and f"bearer  {key}"}
    half_an_emoji = json.dumps({"payments": "2,40 \ud83d\0 BAR\r\n=====\r\nLong "
                                            + "x" * 5000})
    assert client.post("/api/inbox", content=half_an_emoji,
                       headers=headers).text == inbox.RECEIVED
    first, second = texts(ask(client, phone))
    assert first.startswith("2,40 ") and first.endswith("BAR")
    assert len(second) == inbox.MAX_TEXT_LEN


@pytest.mark.parametrize("body", [b"", b"not json", b"[]", b'{"payments": 3}',
                                  b'{"other": "x"}', b"\xff",
                                  pytest.param(b"[" * 100000, id="nested")])
def test_what_is_not_a_payment_is_refused_and_says_so(client, phone, body):
    key = turn_on(client, phone)["key"]
    answer = client.post("/api/inbox", content=body,
                         headers={"Authorization": f"Bearer {key}"})
    assert answer.status_code == 400
    assert ask(client, phone)["waiting"] == []


def test_no_refusal_can_be_taken_for_a_yes(client, phone, monkeypatch):
    """The shortcut forgets its payments when it reads either word."""
    key = turn_on(client, phone)["key"]
    monkeypatch.setattr(inbox, "MAX_BYTES", 400)
    monkeypatch.setattr(inbox, "MOST_WAITING", 1)
    send(client, key, COFFEE)
    refused = [send(client, "x" * 43, LUNCH), send(client, key, LUNCH),
               send(client, key, LUNCH * 9), post(client, "/api/inbox", key, {})]
    assert [one.status_code for one in refused] == [401, 507, 413, 400]
    for answer in refused:
        for word in inbox.RECEIVED.split():
            assert word.lower() not in answer.text.lower()
    assert texts(ask(client, phone)) == [COFFEE]


def test_a_phone_that_kept_very_many_gets_rid_of_them(client, phone,
                                                      monkeypatch):
    monkeypatch.setattr(inbox, "MOST_WAITING", 2)
    key = turn_on(client, phone)["key"]
    many = [f"{COFFEE} {n}" for n in range(5)]
    assert send(client, key, *many).text == inbox.RECEIVED
    assert send(client, key, LUNCH).status_code == 507
    # What is known already needs no room.
    assert send(client, key, *many).text == inbox.RECEIVED
    ask(client, phone, *[one["id"] for one in ask(client, phone)["waiting"]])
    assert send(client, key, LUNCH).text == inbox.RECEIVED


def test_decided_ones_are_forgotten_in_time(client, phone, monkeypatch):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE, LUNCH)
    monkeypatch.setattr(registry, "now_iso", lambda: "2020-01-01T10:00:00Z")
    ask(client, phone, ask(client, phone)["waiting"][0]["id"])
    inbox.tidy()
    with closing(sqlite3.connect(db.DATA_DIR / "inbox.db")) as conn:
        rows = conn.execute("SELECT text FROM payments").fetchall()
    assert rows == [(LUNCH,)], "one that waits is never too old"


# --- who ------------------------------------------------------------------------

def test_the_key_only_hands_in(client, phone):
    """Whoever gets hold of it can add to a list, and read nothing at all."""
    key = turn_on(client, phone)["key"]
    for path, body in [
            ("/api/sync", {"device_id": "d", "last_seq": 0, "changes": []}),
            ("/api/inbox/exchange", {}), ("/api/inbox/key", {"on": True})]:
        assert post(client, path, key, body).status_code == 401, path
    for path in ("/api/session", "/api/quotes"):
        assert client.get(path, headers={"Authorization": f"Bearer {key}"}
                          ).status_code == 401, path


def test_a_phones_own_token_does_not_hand_in(client, phone):
    turn_on(client, phone)
    assert send(client, phone, COFFEE).status_code == 401


def test_nobody_else_sees_them(client, phone):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE)
    other, _ = pair(label="other")
    budget("mum")
    mum, _ = pair("mum")
    assert ask(client, other) == {"on": False, "waiting": [], "heard_at": None}
    for token in (other, mum):
        turn_on(client, token)
        assert ask(client, token)["waiting"] == []


def test_a_key_that_got_out_does_not_get_the_payments(client, phone):
    """Not even for somebody of the same household with a phone of their own."""
    mine = turn_on(client, phone)
    send(client, mine["key"], COFFEE)
    other, _ = pair(label="other")
    for guess in ({"key": mine["key"]},
                  {"key": mine["key"], "box": "b" * 32},
                  {"key": "k" * 43, "box": mine["box"]}):
        assert turn_on(client, other, **guess)["key"] != mine["key"]
        assert ask(client, other)["waiting"] == []
    assert send(client, mine["key"], LUNCH).text == inbox.RECEIVED
    assert texts(ask(client, phone)) == [COFFEE, LUNCH]


def test_a_read_only_phone_gets_no_key(client):
    budget()
    token, _ = pair(role="viewer")
    assert post(client, "/api/inbox/key", token, {"on": True}).status_code == 403
    assert post(client, "/api/inbox/exchange", token, {}).status_code == 403


def test_without_a_token_there_is_nothing(client):
    for path in ("/api/inbox", "/api/inbox/key", "/api/inbox/exchange"):
        assert client.post(path, json={"on": True}).status_code == 401


def test_turned_off_the_key_is_worth_nothing(client, phone):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE)
    post(client, "/api/inbox/key", phone, {"on": False})
    assert send(client, key, LUNCH).status_code == 401
    assert ask(client, phone)["on"] is False
    with closing(sqlite3.connect(db.DATA_DIR / "inbox.db")) as conn:
        assert not conn.execute("SELECT * FROM payments").fetchall()
    assert turn_on(client, phone)["key"] != key


@pytest.mark.parametrize("what", ["device", "code"])
def test_revoking_ends_it_and_erases_what_waited(client, phone, what, capsys):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE)
    args = (["revoke-device", registry._token_hash(phone)[:12]]
            if what == "device" else ["revoke-code", "1"])
    parsed = manage.build_parser().parse_args(args)
    assert parsed.func(parsed) == 0
    assert send(client, key, LUNCH).status_code == 401
    assert b"BAR 0418" not in (db.DATA_DIR / "inbox.db").read_bytes()


def test_a_revocation_by_an_older_version_counts_as_well(client, phone):
    """It knows nothing of this table, and deletes the session only."""
    key = turn_on(client, phone)["key"]
    with closing(registry.connect()) as conn, conn:
        conn.execute("DELETE FROM sessions")
    assert send(client, key, COFFEE).status_code == 401


# --- the same phone, later -------------------------------------------------------

@pytest.mark.parametrize("revoked", [True, False])
def test_with_a_new_code_the_shortcut_goes_on_as_it_is(client, phone, revoked):
    mine = turn_on(client, phone)
    send(client, mine["key"], COFFEE)
    if revoked:
        registry.revoke_code(1)
        assert send(client, mine["key"], LUNCH).status_code == 401
    again, _ = pair()
    assert ask(client, again)["on"] is False
    assert turn_on(client, again, **mine) == mine
    assert send(client, mine["key"], LUNCH).text == inbox.RECEIVED
    assert texts(ask(client, again)) == [COFFEE, LUNCH]


def test_turned_on_twice_nothing_is_lost(client, phone):
    """The first answer never arrived, and the phone asks again."""
    first = turn_on(client, phone)
    send(client, first["key"], COFFEE)
    second = turn_on(client, phone)
    assert second["key"] != first["key"]
    assert send(client, first["key"], LUNCH).status_code == 401
    assert texts(ask(client, phone)) == [COFFEE]


def test_it_goes_on_if_the_file_is_lost(client, phone):
    key = turn_on(client, phone)["key"]
    send(client, key, COFFEE)
    (db.DATA_DIR / "inbox.db").unlink()
    assert ask(client, phone)["waiting"] == []
    assert send(client, key, LUNCH).text == inbox.RECEIVED
    assert texts(ask(client, phone)) == [LUNCH]
