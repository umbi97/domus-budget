"""Which category an entry is filed under.

An entry, and the template of a repetition, says it by id. It carries the names
too: they are what an app from before version 1.2 goes by, and what is left to
show when the category is gone. A category therefore changes name in one place,
and the names on the entries follow from it.

app/src/core/categories.js files entries by the same rule, for a device that is
offline. tests/filing-cases.json holds both to it.
"""

import json
import sqlite3
import uuid

IDS = ("category_id", "subcategory_id")
LABELS = ("category_id", "category", "subcategory_id", "subcategory")


def stored_parts(conn: sqlite3.Connection, category_id: str) -> list:
    """The subcategories of a stored category, as [{"id", "name"}]."""
    row = conn.execute("SELECT subcategories FROM categories WHERE id = ?",
                       (category_id,)).fetchone()
    return json.loads(row["subcategories"]) if row else []


def settle_parts(conn: sqlite3.Connection, row: dict) -> list:
    """The subcategories of a category that arrived, each with its id.

    One that comes with names only is from an app that knows nothing else. A
    name that was there keeps its id, and any other is new. An app like that may
    also have carried along ids it was given, next to names it changed: they are
    believed only while the two lists agree.
    """
    names = row["subcategories"]
    parts = row.get("parts")
    if parts and [part["name"] for part in parts] == names:
        return [{"id": part["id"], "name": part["name"]} for part in parts]
    known = {part["name"]: part["id"]
             for part in stored_parts(conn, row["id"])}
    return [{"id": known.get(name) or str(uuid.uuid4()), "name": name}
            for name in names]


def _text(value) -> str:
    """Nobody checks what is inside a template, or comes with a deletion."""
    return value if isinstance(value, str) else ""


class Shelf:
    """The live categories of a budget, as entries are filed under them."""

    def __init__(self, conn: sqlite3.Connection):
        self._conn = conn
        self.forget()

    def forget(self) -> None:
        """Read again next time: a category may have changed."""
        self._by_id = None
        self._by_name = {}

    def _read(self) -> None:
        self._by_id = {}
        # Two devices can each make a category with the same name. Going by
        # name, it is the older one.
        for row in self._conn.execute(
                "SELECT id, name, subcategories FROM categories"
                " WHERE deleted = 0 ORDER BY COALESCE(created_at, ''), id"):
            parts = json.loads(row["subcategories"])
            category = {
                "id": row["id"], "name": row["name"],
                "names": {part["id"]: part["name"] for part in parts},
                "ids": {part["name"]: part["id"] for part in parts},
            }
            self._by_id[row["id"]] = category
            self._by_name.setdefault(row["name"], category)

    def place(self, entry: dict) -> dict:
        """The entry with its ids and its names in agreement.

        The id decides. Without one, or with that of a category that is gone,
        the name does. What neither can place is left as it came.
        """
        if self._by_id is None:
            self._read()
        category_id, category, part_id, part = (
            _text(entry.get(field)) for field in LABELS)
        found = self._by_id.get(category_id) or self._by_name.get(category)
        if found is None:
            return entry
        placed = {**entry, "category_id": found["id"],
                  "category": found["name"]}
        if part_id not in found["names"]:
            part_id = found["ids"].get(part)
        if part_id is not None:
            placed.update(subcategory_id=part_id,
                          subcategory=found["names"][part_id])
        return placed


def file_entry(shelf: Shelf, table: str, row: dict, stored: dict = None) -> dict:
    """An entry or a repetition that arrived, filed.

    `stored` is the version it replaces, if there is one: where the names are
    still the same, so is the place, even if another category shares the name.
    """
    if table == "recurrences":
        if row["record_type"] != "transaction":
            return row
        return {**row, "template": _file(shelf, row["template"],
                                         (stored or {}).get("template"))}
    return _file(shelf, row, stored)


def _file(shelf: Shelf, entry: dict, stored: dict = None) -> dict:
    entry = {**entry, **{field: _text(entry.get(field)) for field in IDS}}
    if stored and not entry["category_id"] \
            and stored.get("category") == entry.get("category"):
        entry["category_id"] = stored.get("category_id") or ""
        if stored.get("subcategory") == entry.get("subcategory"):
            entry["subcategory_id"] = stored.get("subcategory_id") or ""
    return shelf.place(entry)


def without_ids(table: str, row: dict) -> dict:
    """A row as an app from before version 1.2 knows it."""
    if table == "categories":
        return {k: v for k, v in row.items() if k != "parts"}
    if table == "transactions":
        return {k: v for k, v in row.items() if k not in IDS}
    if table == "recurrences" and isinstance(row.get("template"), dict):
        return {**row, "template": {k: v for k, v in row["template"].items()
                                    if k not in IDS}}
    return row


def refile(conn: sqlite3.Connection, shelf: Shelf, category: dict,
           next_seq) -> None:
    """File again whatever a change to a category concerns.

    That is what is under it, and what was left with the name it has now. This
    is no edit: the entries keep their time, so a correction somebody made in
    the meantime is still newer, and wins. They do get a number, or the devices
    would not be sent them.
    """
    seq = None
    for row in conn.execute(
            f"SELECT id, {', '.join(LABELS)} FROM transactions"
            " WHERE deleted = 0 AND (category_id = ? OR category = ?)",
            (category["id"], _text(category.get("name")))).fetchall():
        entry = dict(row)
        placed = shelf.place(entry)
        if placed == entry:
            continue
        seq = seq or next_seq(conn)
        conn.execute(
            f"UPDATE transactions SET {', '.join(f'{f} = ?' for f in LABELS)},"
            " server_seq = ? WHERE id = ?",
            (*(placed[f] for f in LABELS), seq, entry["id"]))
    for row in conn.execute(
            "SELECT id, template FROM recurrences"
            " WHERE deleted = 0 AND record_type = 'transaction'").fetchall():
        template = json.loads(row["template"])
        placed = shelf.place(template)
        if placed == template:
            continue
        seq = seq or next_seq(conn)
        conn.execute(
            "UPDATE recurrences SET template = ?, server_seq = ? WHERE id = ?",
            (json.dumps(placed, ensure_ascii=False), seq, row["id"]))
