"""How an amount is divided between the people it concerns.

What is stored is what each of them pays, and any parts are accepted as long as
they add up. This is only for what comes from an app that knows no other way
than equal parts, one from before version 1.5: whatever is corrected there, the
date or a word of the description, comes back divided equally again.

app/src/core/split.js divides by the same rule. tests/split-cases.json holds
both to it.
"""


def split_by(cents: int, weights: list) -> list:
    """What everyone pays of an amount, which is below zero for a refund.

    Each part is cut down to the cent, and the cents left over go one by one to
    whoever lost most of one; between equals, to the first in the list.
    """
    whole = sum(weights)
    parts = [abs(cents) * weight // whole for weight in weights]
    lost = [abs(cents) * weight % whole for weight in weights]
    left = abs(cents) - sum(parts)
    # sorted() leaves equals in the order they were.
    for place in sorted(range(len(parts)), key=lambda i: -lost[i])[:left]:
        parts[place] += 1
    return [-part for part in parts] if cents < 0 else parts


def _are_equal(shares: list) -> bool:
    """Whether an equal split gives these, odd cents included."""
    sizes = [abs(share["share_cents"]) for share in shares]
    return max(sizes) - min(sizes) <= 1


def keep_parts(row: dict, stored: dict) -> dict:
    """An entry edited by an app that divides everything equally.

    It gets back the proportions it had, on the amount it has now. Not when the
    people are others: somebody chose them, and equal parts between them is all
    that app could be asked for.
    """
    had = {share["user_id"]: abs(share["share_cents"])
           for share in stored["shares"]}
    people = [share["user_id"] for share in row["shares"]]
    if (set(people) != set(had) or not _are_equal(row["shares"])
            or _are_equal(stored["shares"])):
        return row
    parts = split_by(row["amount_cents"], [had[person] for person in people])
    return {**row, "shares": [
        {"user_id": person, "share_cents": part}
        for person, part in zip(people, parts)]}
