"""Copies of every budget and of who may open it, and putting one back.

    python manage.py backup                    # into data/backups
    python manage.py backup E:\\domus --keep 12
    python manage.py restore E:\\domus\\domus-backup-2026-12-29-193000.zip

A budget is not safe to copy as a file while the server runs: SQLite keeps the
latest entries in a second file beside it, and a copy that catches one without
the other is missing them, or does not open at all. Everything here goes through
SQLite's own backup, which gives a complete copy whatever else is going on, and
both commands can be used with the server running.

A backup is one zip holding the files as they are: registry.db and
budgets/<id>.db. No format to outlive, and any SQLite tool opens them. The
payments waiting on somebody's phone are left out on purpose: see inbox.py.
"""

import os
import re
import shutil
import sqlite3
import tempfile
import zipfile
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import db
import registry

NAME_RE = re.compile(r"domus-backup-\d{4}-\d{2}-\d{2}-\d{6}(-\d+)?\.zip")
REGISTRY = "registry.db"


class BackupError(Exception):
    """Said to whoever is at the keyboard, as it is."""


def default_folder() -> Path:
    return db.DATA_DIR / "backups"


# --- making one ---------------------------------------------------------

def _check(path: Path) -> None:
    """Raise unless the file is a database SQLite finds nothing wrong with."""
    try:
        with closing(sqlite3.connect(path)) as conn:
            answer = conn.execute("PRAGMA integrity_check").fetchone()[0]
    except sqlite3.DatabaseError as exc:
        answer = str(exc)
    if answer != "ok":
        raise BackupError(f"{path.name} is damaged ({answer.splitlines()[0]})")


def _is_sound(path: Path) -> bool:
    try:
        _check(path)
    except BackupError:
        return False
    return True


def _copy_database(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with closing(sqlite3.connect(source)) as src, \
                closing(sqlite3.connect(target)) as dst:
            src.backup(dst)
            # One file that stands by itself, with nothing kept beside it.
            dst.execute("PRAGMA journal_mode = DELETE")
    except sqlite3.DatabaseError as exc:
        raise BackupError(f"{source.name} could not be read ({exc})") from exc
    _check(target)


def _live_files() -> dict:
    """{name in the backup: path} of every database there is."""
    files = {}
    if registry.REGISTRY_PATH.exists():
        files[REGISTRY] = registry.REGISTRY_PATH
    for path in sorted(db.BUDGETS_DIR.glob("*.db")):
        if db.valid_budget_id(path.stem):
            files[f"budgets/{path.name}"] = path
    return files


def create(folder: Path) -> Path:
    """Write a backup into `folder` and return its path.

    It gets its final name only once it is complete and has been checked, so a
    file with that name is always one that can be restored. If any database is
    damaged there is no backup: a copy without it would look like a good one.
    """
    files = _live_files()
    if not set(files) - {REGISTRY}:
        # Run by a scheduler that was not told where the data is, this would
        # otherwise report a success every week and hold nothing.
        raise BackupError(
            f"there is no budget in {db.DATA_DIR}, so nothing was backed up. "
            f"If the server keeps its data somewhere else, BUDGET_DATA_DIR has "
            f"to be set for this command too")
    return _write(files, Path(folder))


def missing() -> list:
    """Budgets this server has the codes of, and no file: in no backup."""
    return [row["id"] for row in registry.list_budgets()
            if not db.budget_db_path(row["id"]).exists()]


def save_current() -> Path | None:
    """What `restore` is about to write over, except what is beyond copying."""
    files = {name: path for name, path in _live_files().items()
             if _is_sound(path)}
    if set(files) <= {REGISTRY} and not registry.list_budgets():
        return None     # a new machine: nothing here yet
    return _write(files, default_folder())


def _write(files: dict, folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".domus-", dir=folder) as work:
        draft = Path(work) / "draft.zip"
        with zipfile.ZipFile(draft, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, path in files.items():
                copy = Path(work) / name
                _copy_database(path, copy)
                archive.write(copy, name)
        target = _free_name(folder)
        os.replace(draft, target)
    return target


def _free_name(folder: Path) -> Path:
    stem = f"domus-backup-{datetime.now():%Y-%m-%d-%H%M%S}"
    target, extra = folder / f"{stem}.zip", 1
    while target.exists():
        extra += 1
        target = folder / f"{stem}-{extra}.zip"
    return target


def prune(folder: Path, keep: int) -> list:
    """Delete all but the newest `keep` backups. Nothing else in the folder."""
    ours = sorted((p for p in Path(folder).iterdir()
                   if NAME_RE.fullmatch(p.name)),
                  key=lambda p: (p.name[:30], len(p.name), p.name))
    old = ours[:-keep] if keep > 0 else []
    for path in old:
        path.unlink()
    return old


# --- reading one --------------------------------------------------------

@dataclass
class Copy:
    """A backup unpacked into a folder of its own: {budget id: path}."""
    budgets: dict
    registry: Path | None


@contextmanager
def opened(source: Path):
    """Unpack a backup next to the data, check it, and tidy up afterwards.

    Also takes what people made before this command existed: a copy of the data
    folder, or of a single budget file.
    """
    source = Path(source)
    if not source.exists():
        raise BackupError(f"there is no {source}")
    db.DATA_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".restore-",
                                     dir=db.DATA_DIR) as work:
        work = Path(work)
        if source.is_dir():
            _gather_folder(source, work)
        elif source.suffix.lower() == ".zip":
            _gather_zip(source, work)
        else:
            _gather_file(source, work / "budgets")
        copy = Copy(
            budgets={p.stem: p for p in sorted((work / "budgets").glob("*.db"))
                     if db.valid_budget_id(p.stem)},
            registry=(work / REGISTRY) if (work / REGISTRY).exists() else None)
        if not copy.budgets:
            raise BackupError(f"there is no budget in {source}")
        # All of them before anything is replaced: a backup is put back whole or
        # not at all.
        if copy.registry:
            _check(copy.registry)
        for path in copy.budgets.values():
            _check(path)
            with closing(db.get_connection(path)) as conn:
                db.upgrade_schema(conn)
        yield copy


def _gather_zip(source: Path, work: Path) -> None:
    try:
        with zipfile.ZipFile(source) as archive:
            for name in archive.namelist():
                # Only the names a backup has. What the file claims to be called
                # must never decide where on this machine it is written.
                folder, _, file = name.rpartition("/")
                known = name == REGISTRY or (
                    folder == "budgets" and file.endswith(".db")
                    and db.valid_budget_id(file[:-3]))
                if not known:
                    continue
                target = work / name
                target.parent.mkdir(exist_ok=True)
                with archive.open(name) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
    except (zipfile.BadZipFile, EOFError, OSError) as exc:
        raise BackupError(f"{source.name} is incomplete or damaged ({exc})"
                          ) from exc


def _gather_folder(source: Path, work: Path) -> None:
    if (source / REGISTRY).exists():
        _gather_file(source / REGISTRY, work)
    for path in (source / "budgets").glob("*.db"):
        _gather_file(path, work / "budgets")


def _gather_file(source: Path, folder: Path) -> None:
    folder.mkdir(exist_ok=True)
    shutil.copyfile(source, folder / source.name)
    # The latest entries may be in here: see the top of this file.
    wal = source.with_name(source.name + "-wal")
    if wal.exists():
        shutil.copyfile(wal, folder / wal.name)


# --- putting it back ----------------------------------------------------

@dataclass
class Step:
    """One budget to put back, and what that means here."""
    source_id: str
    target_id: str
    name: str
    path: Path
    replaces: bool      # there is a budget with entries in it to go over
    registered: bool    # its codes and devices here are kept as they are


def plan(copy: Copy, only: str = None, new_id: str = None) -> list:
    """What restoring would do. Raises rather than mix two budgets up."""
    if only and only not in copy.budgets:
        raise BackupError(f"no budget '{only}' in this backup: it has "
                          f"{', '.join(copy.budgets)}")
    wanted = [only] if only else list(copy.budgets)
    if new_id and len(wanted) > 1:
        raise BackupError("--as needs one budget: say which, out of "
                          f"{', '.join(wanted)}")
    if new_id and not db.valid_budget_id(new_id):
        raise BackupError(f"invalid id '{new_id}'")

    theirs = _registered_in(copy)
    here = {row["uid"]: row["id"] for row in registry.list_budgets()}
    steps = []
    for source_id in wanted:
        target_id = new_id or source_id
        old = theirs.get(source_id)
        ours = registry.get_budget(target_id)
        if ours and old and ours["uid"] != old["uid"]:
            raise BackupError(
                f"'{target_id}' here is a different budget from the one in the "
                f"backup, and would be lost. Restore it under another id: "
                f"restore ... {source_id} --as {target_id}-restored")
        if not ours and old and old["uid"] in here:
            raise BackupError(f"this budget is already here, as "
                              f"'{here[old['uid']]}': restore it there")
        steps.append(Step(
            source_id=source_id, target_id=target_id,
            name=(ours or old or {"name": target_id})["name"],
            path=copy.budgets[source_id],
            replaces=db.budget_db_path(target_id).exists(),
            registered=ours is not None))
    return steps


def _registered_in(copy: Copy) -> dict:
    if not copy.registry:
        return {}
    with closing(sqlite3.connect(copy.registry)) as conn:
        conn.row_factory = sqlite3.Row
        # An older registry may lack a table added since.
        conn.executescript(registry.SCHEMA)
        return {row["id"]: row
                for row in conn.execute("SELECT * FROM budgets")}


def restore(copy: Copy, steps: list) -> None:
    for step in steps:
        with closing(db.get_connection(step.path)) as conn:
            # Tells every device that this is not the file it knew, so that it
            # sends back what it has and this copy does not: sync.handle_sync.
            db.new_generation(conn)
            conn.commit()
        _put_in_place(step.path, db.budget_db_path(step.target_id))
        if not step.registered:
            registry.adopt_budget(copy.registry, step.source_id, step.target_id)


def _put_in_place(copy: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and not _is_sound(target):
        # Nothing can be written into a file SQLite cannot read. Kept, in case
        # somebody can get more out of it than this can.
        _set_aside(target)
    # Written into the live file rather than swapped for it: it is a transaction
    # like any other, so a server that is running sees one or the other.
    with closing(sqlite3.connect(copy)) as src, \
            closing(sqlite3.connect(target, timeout=30)) as dst:
        src.backup(dst)
    _check(target)


def _set_aside(path: Path) -> None:
    stamp = f"{datetime.now():%Y-%m-%d-%H%M%S}"
    folder = default_folder()
    folder.mkdir(parents=True, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        part = path.with_name(path.name + suffix)
        if not part.exists():
            continue
        try:
            os.replace(part, folder / f"{path.stem}-damaged-{stamp}.db{suffix}")
        except OSError as exc:
            raise BackupError(f"{part.name} is in use: stop the server and "
                              f"try again") from exc
