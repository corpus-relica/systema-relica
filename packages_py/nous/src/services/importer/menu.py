"""The import menu (#1273): the methods an import uses, read live.

A short menu, not every method (operator, 2026-10-08): the eleven the
hand-written reference needed (#1274). The model reaches any other with
`describe_method`. Parameters come from the graph, never restated here, so a
renamed parameter can't leave the menu stale.
"""

from typing import Any, Dict, List, Set, Tuple

from ...uids import is_uid

# In the order an import tends to use them.
MENU_METHODS = [
    "create",
    "createOccurrence",
    "say",
    "show",
    "addInvolvement",
    "addParticipant",
    "occursBefore",
    "setPlace",
    "locate",
    "makePartOf",
    "addQualifiedAspect",
]

# How an import uses each one: what the target is and what it gives back.
# Most method definitions carry no description, and those that do are
# written for modellers, not for choosing a call.
USES = {
    "create": "target = the kind (the same UID as kindUid), a kind of physical object. A new thing: a person, an object, a place, only once resolve hasn't matched it (a matched one is used by its UID). Not an event (createOccurrence) or an aspect (addQualifiedAspect on its owner). Its `let` stands for the new thing.",
    "createOccurrence": "target = the kind of occurrence (the same UID as kindUid). A new event or activity, or a conversation to put lines in.",
    "say": "target = the conversation (an occurrence under communication). One spoken line, its text as written. Its `let` stands for the line, an occurrence.",
    "show": "target = the screen, a visual display unit (make a new screen with that kind). Text shown on it. Its `let` stands for the showing, an occurrence.",
    "addInvolvement": "target = the occurrence; objectUid = a thing involved in it, in the role involvementRelUid (below).",
    "addParticipant": "target = the occurrence; participantUid = a thing taking part (who does it: addInvolvement with 4761).",
    "occursBefore": "target = an occurrence (an event, a line or a showing); successorUid = the one that happens next.",
    "setPlace": "target = the occurrence; placeUid = where it happened.",
    "locate": "target = a thing; locationUid = where it is.",
    "makePartOf": "target = a part (a room, a door); wholeUid = what it is part of.",
    "addQualifiedAspect": "target = the thing; aspectKindUid = the aspect kind (find_kind, e.g. a colour); qualificationUid = its value (find_value).",
}

# The involvement relations addInvolvement may be given. Their UIDs count as
# shown to the model, so a step may use them without a search.
INVOLVEMENTS = [
    ("4761", "involvement as performer", "who does it"),
    ("5644", "involvement as participant", "takes part (addParticipant's default)"),
    ("4763", "involvement as tool", "a thing used to do it"),
    ("4785", "involvement as input", "consumed or changed by it"),
    ("4786", "involvement as output", "made by it"),
]


class MenuError(Exception):
    """The graph lacks a method the menu needs."""


def build_menu(methods: List[Dict[str, Any]]) -> Tuple[str, Set[str]]:
    """The menu's text for the prompt, and the UIDs it shows: the involvement
    relations and the kinds the methods are called on (a new screen is made
    with `show`'s kind, visual display unit, #1298)."""
    by_name: Dict[str, List[Dict[str, Any]]] = {}
    for row in methods:
        by_name.setdefault(row.get("name"), []).append(row)
    missing = [name for name in MENU_METHODS if name not in by_name]
    if missing:
        raise MenuError(f"The graph has no method {', '.join(missing)}: the seeds define every menu method")

    lines = []
    shown: Set[str] = {uid for uid, _, _ in INVOLVEMENTS}
    for name in MENU_METHODS:
        rows = by_name[name]
        first = rows[0]
        params = ", ".join(_param(p) for p in first.get("params") or [])
        on = ", ".join(sorted({f"{r.get('kindName')} ({r.get('kindUid')})" for r in rows}))
        shown |= {r["kindUid"] for r in rows if is_uid(r.get("kindUid"))}
        use = USES.get(name) or _first_sentence(first.get("description"))
        lines.append(f"- {name}({params}), called on {on}. {use}")

    lines.append("")
    lines.append("Involvement relations for addInvolvement's involvementRelUid:")
    for uid, rel, use in INVOLVEMENTS:
        lines.append(f"- {uid} {rel}: {use}")
    return "\n".join(lines), shown


def _param(p: Dict[str, Any]) -> str:
    optional = "" if p.get("required", True) else "?"
    return f"{p.get('name')}{optional}"


def _first_sentence(text: Any, limit: int = 240) -> str:
    text = " ".join(str(text or "").split())
    if not text:
        return "(no description)"
    end = text.find(". ")
    sentence = text if end == -1 else text[: end + 1]
    return sentence if len(sentence) <= limit else sentence[: limit - 1] + "…"
