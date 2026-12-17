"""How much of a read the model is handed, and how the rest is reached (#999).

A read tool used to hand the model whatever Portal answered. One cone read
(970002 "information", about 3,600 facts) came to several times the model's
whole context window, and a turn that receives that is not slow, it is dead:
the API refuses the request. So every tool whose answer can grow without bound
cuts it into PAGES here, and every page says what it holds and how to get the
next one.

Two rules make a page trustworthy:

  * **It is cut by size, not only by count.** A page of 100 facts with long
    definitions is several times one without, so a page stops early when its
    rows would pass `PAGE_CHARS`, and reports the range it really holds. The
    bridge's last-resort guard (`agent/results.fit`) would otherwise cut it
    again, and the model would be told a next offset that skips rows.
  * **Its order is fixed.** An offset only means something if the same graph
    always lists in the same order. Portal's cone arrives in Redis set order,
    which is not defined, so `cone_order` sorts it.

The numbers live here, once, and the bridge imports them.
"""

import json
from typing import Any, Dict, List, Sequence, Tuple

from ..uids import uid_order

# Items in a page when the model does not say, and the most it may ask for.
DEFAULT_LIMIT = 100
MAX_LIMIT = 300

# The most one tool answer may hold, in characters of its JSON. About 13k
# tokens: this JSON runs about 3 characters a token (the failure in #999 came to
# 2.7), not the usual 4.
MAX_RESULT_CHARS = 40_000

# The most all of one turn's tool answers may hold together. A per-answer cap
# alone doesn't keep a turn alive: every answer stays in full for the rest of
# the turn, and eight full ones are about 100k tokens.
TURN_BUDGET_CHARS = 240_000

# What a page's rows may take, leaving room in `MAX_RESULT_CHARS` for the
# page's note and the answer's other keys.
PAGE_CHARS = MAX_RESULT_CHARS - 2_000

# Facts a load or unload repeats back. Everything is loaded; this is only how
# much of it the reply shows.
LOAD_ECHO_LIMIT = 50


def size_of(value: Any) -> int:
    """Characters of `value` as JSON, the way the model will receive it."""
    return len(json.dumps(value, ensure_ascii=False, default=str))


def clamp_limit(limit: Any) -> int:
    if limit is None:
        return DEFAULT_LIMIT
    return max(1, min(int(limit), MAX_LIMIT))


def clamp_offset(offset: Any) -> int:
    if offset is None:
        return 0
    return max(0, int(offset))


def page(
    rows: Sequence[Any],
    limit: Any = None,
    offset: Any = None,
    max_chars: int = PAGE_CHARS,
    noun: str = "facts",
) -> Tuple[List[Any], Dict[str, Any]]:
    """One page of `rows` and what to tell the model about it.

    The metadata always has `totalCount`. A page that is not the whole list
    also has `offset`, `shown`, `truncated` (more come after it), `nextOffset`
    when they do, and a `note` in words: the range (1-based, "facts 101 to
    200 of 3586"), why it stopped early if its size did, and the call for the
    next page (0-based, "offset=200"). A whole list from 0 carries only
    `totalCount`, so small answers look as they always did.
    """
    total = len(rows)
    limit = clamp_limit(limit)
    offset = clamp_offset(offset)

    if offset >= total and total:
        return [], {
            "totalCount": total,
            "offset": offset,
            "shown": 0,
            "truncated": False,
            "note": f"No {noun} at offset {offset}: there are {total}.",
        }

    window = list(rows[offset : offset + limit])
    kept: List[Any] = []
    used = 2  # the list's brackets
    cut_by_size = False
    for row in window:
        cost = size_of(row) + 2  # the row and the ", " before the next
        # The first row always goes in: a page of nothing would never move on.
        # A row too big for any page is the guard's to cut (agent/results.fit).
        if kept and used + cost > max_chars:
            cut_by_size = True
            break
        kept.append(row)
        used += cost

    shown = len(kept)
    end = offset + shown
    meta: Dict[str, Any] = {"totalCount": total}
    if offset == 0 and end == total:
        return kept, meta

    more = end < total
    meta.update({"offset": offset, "shown": shown, "truncated": more})
    note = f"Showing {noun} {offset + 1} to {end} of {total}."
    if cut_by_size:
        note += f" The page stopped at {shown} to stay under {MAX_RESULT_CHARS} characters."
    if more:
        meta["nextOffset"] = end
        note += f" For the next page call again with offset={end}."
    else:
        note += " That is the last page."
    meta["note"] = note
    return kept, meta


def uid_key(value: Any) -> Tuple[int, int, str]:
    """A UID's place in "lowest UID first" order, for sorting (#36).

    UIDs are text (digits, or `#` numbers such as "#34E-1"), so neither text
    order ("1000000000" before "730000") nor `int()` (which fails on a `#`
    number) is right; see `src.uids.uid_order`."""
    return uid_order(value)


def cone_order(rows: Sequence[Dict[str, Any]], root_uid: Any) -> List[Dict[str, Any]]:
    """A cone's rows, nearest subtypes first, in an order that never varies.

    Each row is a 1146 fact, subtype on the left, one of its supertypes on the
    right. A subtype's step is how far it sits below `root_uid`, counted over
    the rows themselves: a row whose supertype is the root is step 1, one under
    a step-1 subtype step 2, and a subtype with several parents takes its
    shortest route. Rows sort by (step, subtype, supertype, fact). A subtype
    no route reaches (only through a value's 1726 link, or a row set that
    lost its middle) sorts after every reachable one.

    The order depends only on WHICH rows there are, never on the order they
    arrived in, so the same graph pages the same way every time.
    """
    root = root_uid
    below: Dict[Any, List[Any]] = {}
    for row in rows:
        below.setdefault(row.get("rh_object_uid"), []).append(row.get("lh_object_uid"))

    step = {root: 0}
    frontier = [root]
    while frontier:
        following = []
        for uid in frontier:
            for sub in below.get(uid, ()):
                if sub not in step:
                    step[sub] = step[uid] + 1
                    following.append(sub)
        frontier = following

    def key(row: Dict[str, Any]) -> Tuple[Any, ...]:
        sub = row.get("lh_object_uid")
        reached = sub in step
        return (
            0 if reached else 1,
            step.get(sub, 0),
            uid_key(sub),
            uid_key(row.get("rh_object_uid")),
            uid_key(row.get("fact_uid")),
        )

    return sorted(rows, key=key)


def distinct_subtypes(rows: Sequence[Dict[str, Any]]) -> int:
    """How many kinds a cone holds: a kind with two supertypes has two rows."""
    return len({row.get("lh_object_uid") for row in rows if isinstance(row, dict)})
