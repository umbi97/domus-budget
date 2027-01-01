"""A backup is worth what comes back out of it.

So nearly every test here goes the whole way: make one, lose something, put it
back, and look at what a device would be told. What is at stake each time is the
same: no entry disappears, no budget ends up in another's place, and access that
was taken away stays taken away.
"""

import gc
import shutil
import sqlite3
import zipfile
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

import backup
import db
import main
import manage
import old_files
import registry


@pytest.fixture(autouse=True)
def data(tmp_path, monkeypatch):
    use(tmp_path / "data", monkeypatch)
    return tmp_path / "data"


def use(folder, monkeypatch):
    """Point the server at a data folder, as moving to another machine does."""
    monkeypatch.setattr(db, "DATA_DIR", folder)
    monkeypatch.setattr(db, "BUDGETS_DIR", folder / "budgets")
    monkeypatch.setattr(registry, "REGISTRY_PATH", folder / "registry.db")
    registry.init_registry()


def new_budget(budget_id="home", name="Home"):
    registry.create_budget(budget_id, name)
    db.init_budget_db(db.budget_db_path(budget_id))


def device(budget_id="home", label="phone"):
    code = registry.add_code(budget_id, label, "editor")
    _, code_id, role = registry.verify_code(code)
    return registry.create_session(budget_id, code_id, role, label, label)


def expense(row_id, cents=1000, stamp="2026-01-01T10:00:00.000Z"):
    return {"table": "transactions", "row": {
        "id": row_id, "date": "2026-01-01", "amount_cents": cents,
        "direction": "expense", "subject": "Shop", "description": "",
        "category": "Food", "subcategory": "Groceries",
        "shares": [{"user_id": "u1", "share_cents": cents}],
        "device_id": "a", "created_at": stamp, "updated_at": stamp,
        "deleted": 0}}


def sync(token, *changes, last_seq=0, generation=""):
    answer = TestClient(main.app).post(
        "/api/sync", headers={"Authorization": f"Bearer {token}"},
        json={"device_id": "a", "last_seq": last_seq, "generation": generation,
              "changes": list(changes)})
    assert answer.status_code == 200, answer.text
    return answer.json()


def entries(answer):
    return {c["row"]["id"]: c["row"]["amount_cents"]
            for c in answer["changes"] if c["table"] == "transactions"}


def put_back(source, *args):
    parsed = manage.build_parser().parse_args(
        ["restore", str(source), *args, "--yes"])
    return parsed.func(parsed)


# --- the whole way round ---------------------------------------------------

def test_what_was_backed_up_comes_back(tmp_path):
    new_budget()
    phone = device()
    known = sync(phone, expense("before"))
    saved = backup.create(tmp_path / "usb")
    later = sync(phone, expense("after"), last_seq=known["new_seq"],
                 generation=known["generation"])

    put_back(saved)

    answer = sync(phone, last_seq=later["new_seq"],
                  generation=known["generation"])
    # Everything the file has, under a new generation: that is what makes the
    # phone look for what is missing, and send "after" back.
    assert entries(answer) == {"before": 1000}
    assert answer["generation"] != known["generation"]


def test_a_busy_day_after_the_restoration_does_not_hide_it(tmp_path):
    """Numbers alone cannot tell: the file soon gets past where it was."""
    new_budget()
    phone, laptop = device(), device(label="laptop")
    known = sync(phone, expense("before"))
    saved = backup.create(tmp_path / "usb")
    later = sync(phone, expense("after"), last_seq=known["new_seq"],
                 generation=known["generation"])
    put_back(saved)
    sync(laptop, *(expense(f"new{n}") for n in range(5)))

    answer = sync(phone, last_seq=later["new_seq"],
                  generation=known["generation"])
    assert answer["new_seq"] > later["new_seq"]
    assert "before" in entries(answer) and "after" not in entries(answer)


def test_a_new_machine_goes_on_where_the_old_one_stopped(tmp_path, monkeypatch):
    new_budget()
    new_budget("parents", "Parents")
    phone, other = device(), device("parents", "tablet")
    sync(phone, expense("t1"))
    sync(other, expense("t2"))
    registry.set_setting("quotes.enabled", "1")
    saved = backup.create(tmp_path / "usb")

    use(tmp_path / "new-machine", monkeypatch)
    put_back(saved)

    # The same tokens work: nobody has to enter a code again.
    assert entries(sync(phone)) == {"t1": 1000}
    assert entries(sync(other)) == {"t2": 1000}
    assert registry.get_budget("parents")["name"] == "Parents"
    assert registry.get_setting("quotes.enabled") == "1"


def test_the_backup_is_complete_while_entries_are_being_written(tmp_path):
    new_budget()
    phone = device()
    path = db.budget_db_path("home")
    # An open connection keeps the latest entries in the file beside, which is
    # the case where copying home.db alone loses them.
    with closing(db.get_connection(path)) as held:
        held.execute("SELECT 1 FROM users").fetchall()
        sync(phone, expense("latest"))
        assert path.with_name("home.db-wal").stat().st_size > 0
        saved = backup.create(tmp_path / "usb")
        # And it goes back in without the server letting go of the file.
        sync(phone, expense("later"))
        put_back(saved)
    assert entries(sync(phone)) == {"latest": 1000}


def test_one_budget_can_be_put_back_without_the_others(tmp_path):
    new_budget()
    new_budget("parents", "Parents")
    phone, other = device(), device("parents")
    saved = backup.create(tmp_path / "usb")
    sync(phone, expense("t1"))
    sync(other, expense("t2"))
    put_back(saved, "home")
    assert entries(sync(phone)) == {}
    assert entries(sync(other)) == {"t2": 1000}


def test_what_was_there_is_saved_before_it_is_replaced(tmp_path):
    new_budget()
    phone = device()
    wrong_one = backup.create(tmp_path / "usb")
    sync(phone, expense("t1"))
    put_back(wrong_one)
    [saved] = backup.default_folder().glob("*.zip")
    put_back(saved)
    assert entries(sync(phone)) == {"t1": 1000}


# --- older copies ----------------------------------------------------------

def test_a_copy_of_the_data_folder_can_be_put_back(tmp_path, data):
    """What the installation guide used to say to make."""
    new_budget()
    phone = device()
    with closing(db.get_connection(db.budget_db_path("home"))) as held:
        held.execute("SELECT 1 FROM users").fetchall()
        sync(phone, expense("t1"))
        shutil.copytree(data, tmp_path / "usb")
    sync(phone, expense("t2"))
    put_back(tmp_path / "usb")
    assert entries(sync(phone)) == {"t1": 1000}


def test_a_budget_file_alone_gets_a_registration(tmp_path, monkeypatch):
    new_budget()
    sync(device(), expense("t1"))
    with zipfile.ZipFile(backup.create(tmp_path / "usb")) as archive:
        archive.extract("budgets/home.db", tmp_path)

    use(tmp_path / "new-machine", monkeypatch)
    put_back(tmp_path / "budgets" / "home.db")
    assert entries(sync(device())) == {"t1": 1000}


def test_a_backup_from_before_versions_were_numbered(tmp_path):
    new_budget()
    phone = device()
    sync(phone, expense("t1"))
    saved = tmp_path / "old"
    with zipfile.ZipFile(backup.create(tmp_path / "usb")) as archive:
        archive.extractall(saved)
    (saved / "budgets" / "home.db").unlink()
    old_files.write(saved / "budgets" / "home.db", 0,
                    entries=[("Food", "Groceries")])
    with closing(sqlite3.connect(saved / "registry.db")) as conn:
        conn.execute("DROP TABLE server_settings")
        conn.commit()
    put_back(saved)
    assert entries(sync(phone)) == {"t1": 1000}


# --- access ----------------------------------------------------------------

def test_a_code_revoked_since_the_backup_stays_revoked(tmp_path):
    new_budget()
    phone, lost_phone = device(), device(label="lost phone")
    saved = backup.create(tmp_path / "usb")
    [_, lost] = registry.list_codes("home")
    registry.revoke_code(lost["id"])
    put_back(saved)
    assert registry.resolve_token(lost_phone) is None
    assert registry.resolve_token(phone) is not None


def test_codes_from_a_backup_do_not_land_on_another_budgets(tmp_path,
                                                            monkeypatch):
    """Both registries number their codes from 1."""
    new_budget()
    phone = device()
    saved = backup.create(tmp_path / "usb")

    use(tmp_path / "new-machine", monkeypatch)
    new_budget("parents", "Parents")
    other = device("parents")
    put_back(saved)

    assert registry.resolve_token(phone)["budget_id"] == "home"
    assert registry.resolve_token(other)["budget_id"] == "parents"
    [code] = registry.list_codes("home")
    registry.revoke_code(code["id"])
    assert registry.resolve_token(phone) is None
    assert registry.resolve_token(other) is not None


# --- not mixing budgets up -------------------------------------------------

def test_a_different_budget_with_the_same_id_is_not_overwritten(tmp_path,
                                                                monkeypatch):
    """A new machine, set up by the guide before the backup was thought of."""
    new_budget()
    phone = device()
    sync(phone, expense("t1"))
    saved = backup.create(tmp_path / "usb")

    use(tmp_path / "new-machine", monkeypatch)
    new_budget()
    sync(device(), expense("new"))
    with pytest.raises(backup.BackupError, match="different budget"):
        put_back(saved)

    put_back(saved, "home", "--as", "home-old")
    assert entries(sync(phone)) == {"t1": 1000}
    assert registry.resolve_token(phone)["budget_id"] == "home-old"


def test_the_same_budget_is_not_added_twice(tmp_path):
    new_budget()
    saved = backup.create(tmp_path / "usb")
    with pytest.raises(backup.BackupError, match="already here"):
        put_back(saved, "home", "--as", "copy")


# --- files that are not what they should be --------------------------------

def damage(path):
    content = bytearray(path.read_bytes())
    content[len(content) // 3:len(content) // 2] = b"\xff" * (
        len(content) // 2 - len(content) // 3)
    path.write_bytes(content)


def test_a_damaged_budget_is_not_backed_up_as_if_it_were_good(tmp_path):
    new_budget()
    damage(db.budget_db_path("home"))
    with pytest.raises(backup.BackupError, match="home.db"):
        backup.create(tmp_path / "usb")
    assert list((tmp_path / "usb").iterdir()) == []


def back_up(*args):
    parsed = manage.build_parser().parse_args(["backup", *map(str, args)])
    return parsed.func(parsed)


def test_a_backup_of_nothing_is_not_a_success(tmp_path):
    """What a scheduled backup would find if the data is kept elsewhere."""
    usb = tmp_path / "usb"
    usb.mkdir()
    good = usb / "domus-backup-2026-01-01-120000.zip"
    good.write_bytes(b"")
    with pytest.raises(backup.BackupError, match="BUDGET_DATA_DIR"):
        back_up(usb, "--keep", 1)
    assert list(usb.iterdir()) == [good]


def test_a_budget_whose_file_is_gone_is_pointed_out(tmp_path):
    new_budget()
    new_budget("parents", "Parents")
    usb = tmp_path / "usb"
    back_up(usb)
    db.budget_db_path("parents").unlink()
    with pytest.raises(SystemExit, match="parents"):
        back_up(usb, "--keep", 1)
    # Including the one that still has it.
    assert len(list(usb.iterdir())) == 2


def test_a_new_machine_has_nothing_to_save_first(tmp_path, monkeypatch):
    new_budget()
    saved = backup.create(tmp_path / "usb")
    use(tmp_path / "new-machine", monkeypatch)
    put_back(saved)
    assert not backup.default_folder().exists()


@pytest.mark.parametrize("ruin", [damage, lambda p: p.write_bytes(b"gone")],
                         ids=["partly", "entirely"])
def test_a_damaged_budget_can_be_replaced(tmp_path, ruin):
    new_budget()
    new_budget("parents", "Parents")
    phone = device()
    sync(phone, expense("t1"))
    saved = backup.create(tmp_path / "usb")
    ruin(db.budget_db_path("home"))
    put_back(saved, "home")
    assert entries(sync(phone)) == {"t1": 1000}
    kept = {p.name.split("-")[0] for p in backup.default_folder().iterdir()}
    assert kept == {"home", "domus"}   # the damaged file, and a backup of the rest


def test_a_damaged_registry_can_be_replaced(tmp_path, data, monkeypatch):
    """By the steps manage.py prints: rename it, and restore."""
    new_budget()
    phone = device()
    sync(phone, expense("t1"))
    saved = backup.create(tmp_path / "usb")
    (data / "registry.db").write_bytes(b"gone" * 2000)
    monkeypatch.setattr("sys.argv", ["manage.py", "restore", str(saved), "--yes"])
    with pytest.raises(SystemExit, match="rename that file"):
        manage.main()
    gc.collect()    # closes the file, as the end of the command does

    for part in data.glob("registry.db*"):
        part.rename(part.with_name(f"old-{part.name}"))
    assert manage.main() == 0
    assert entries(sync(phone)) == {"t1": 1000}


def test_a_damaged_backup_changes_nothing(tmp_path):
    new_budget()
    phone = device()
    saved = backup.create(tmp_path / "usb")
    sync(phone, expense("t1"))
    whole = saved.read_bytes()
    for broken in (whole[:len(whole) // 2], b"", whole[:200] + b"x" * 500):
        saved.write_bytes(broken)
        with pytest.raises(backup.BackupError):
            put_back(saved)
    assert entries(sync(phone)) == {"t1": 1000}


def test_names_in_the_zip_cannot_choose_where_they_are_written(tmp_path, data):
    new_budget()
    saved = backup.create(tmp_path / "usb")
    with zipfile.ZipFile(saved, "a") as archive:
        for name in ("../evil.db", "budgets/../../evil.db", "/evil.db",
                     "budgets/Evil Name.db", "C:/evil.db"):
            archive.writestr(name, "x")
    put_back(saved)
    assert not list(tmp_path.rglob("*vil*"))


def test_a_backup_from_a_newer_version_is_refused_whole(tmp_path):
    new_budget("casa", "Casa")   # comes first, and is fine
    new_budget()
    phone = device("casa")
    saved = tmp_path / "newer"
    with zipfile.ZipFile(backup.create(tmp_path / "usb")) as archive:
        archive.extractall(saved)
    with closing(sqlite3.connect(saved / "budgets" / "home.db")) as conn:
        conn.execute(f"PRAGMA user_version = {db.SCHEMA_VERSION + 1}")
    sync(phone, expense("t1"))
    with pytest.raises(db.NewerDatabase):
        put_back(saved)
    assert entries(sync(phone)) == {"t1": 1000}


# --- the commands ----------------------------------------------------------

def test_nothing_happens_without_a_yes(tmp_path, monkeypatch):
    new_budget()
    phone = device()
    saved = backup.create(tmp_path / "usb")
    sync(phone, expense("t1"))
    monkeypatch.setattr("builtins.input", lambda _: "no")
    parsed = manage.build_parser().parse_args(["restore", str(saved)])
    assert parsed.func(parsed) == 1
    assert entries(sync(phone)) == {"t1": 1000}


def test_keeping_the_newest_deletes_only_old_backups(tmp_path):
    names = [f"domus-backup-2026-0{n}-01-120000.zip" for n in range(1, 6)]
    names.append("domus-backup-2026-05-01-120000-2.zip")
    others = ["holiday.zip", "domus-backup-notes.zip", "home.db"]
    for name in names + others:
        (tmp_path / name).write_bytes(b"")
    backup.prune(tmp_path, 2)
    assert {p.name for p in tmp_path.iterdir()} - {"data"} == {
        *others, *names[-2:]}


def test_two_backups_in_the_same_second_are_two_files(tmp_path):
    new_budget()
    assert backup.create(tmp_path / "usb") != backup.create(tmp_path / "usb")


# --- the keys of the shortcuts: see inbox.py ------------------------------------

def hand_in(key, text="paid 2,40 EUR c/o BAR"):
    return TestClient(main.app).post(
        "/api/inbox", json={"payments": text},
        headers={"Authorization": f"Bearer {key}"})


def test_a_shortcut_goes_on_with_a_new_machine(tmp_path, monkeypatch):
    new_budget()
    key, box = registry.open_inbox(registry._token_hash(device()))
    assert hand_in(key).status_code == 200
    made = backup.create(tmp_path)
    with zipfile.ZipFile(made) as archive:
        assert sorted(archive.namelist()) == ["budgets/home.db", "registry.db"]

    use(tmp_path / "new machine", monkeypatch)
    assert hand_in(key).status_code == 401
    put_back(made)
    assert hand_in(key).status_code == 200
    assert registry.inbox_for_key(key) == box


def test_a_backup_from_before_there_were_any(tmp_path, monkeypatch):
    new_budget()
    token = device()
    with closing(registry.connect()) as conn, conn:
        conn.execute("DROP TABLE inbox_keys")
    made = backup.create(tmp_path)
    use(tmp_path / "new machine", monkeypatch)
    put_back(made)
    assert registry.resolve_token(token)["budget_id"] == "home"
    assert registry.live_inboxes() == set()
