"""The mention and its candidates as the judge reads them.

The text is the resolve lab's (ctx `resolve-eval/lab/cards.py` `render`), field
for field, so the cut-off measured there still means what it meant. Change the
wording and the cut-off has to be measured again (#1310).
"""

from typing import Any, Dict, List, Optional

# The kinds the lab's table asks for by name; any other `under` reads as its UID.
# Keyed by UID text (#36): Archivist sends `under` as text.
UNDER_WORDS = {"990010": "a person", "550003": "a colour", "730000": "anything", "2850": "a relation"}
WANT_WORDS = {
    "individual": "an individual thing",
    "kind": "a kind",
    "value": "a value",
    "relation": "a kind of relation",
    "any": "anything",
}


def _value(v: Any) -> str:
    if isinstance(v, bool):
        return "True" if v else "False"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, list):
        return "[" + ", ".join(repr(x) for x in v) + "]"
    return str(v)


def _render(fields: List[tuple], label: Optional[str] = None) -> str:
    lines = [f"[{label}]"] if label else []
    for key, v in fields:
        if v in (None, "", [], {}):
            continue
        if key == "facts":
            lines.append("facts:")
            lines += [f"  - {s}" for s in v]
        elif key == "kind chain":
            lines.append("kind chain: " + " > ".join(" / ".join(level) for level in v))
        elif isinstance(v, dict):
            lines.append(f"{key}: " + "; ".join(f"{a}: {_value(b)}" for a, b in v.items()))
        elif isinstance(v, list):
            lines.append(f"{key}: " + ", ".join(map(str, v)))
        else:
            lines.append(f"{key}: {_value(v)}")
    return "\n".join(lines)


def mention_text(mention: Dict[str, Any]) -> str:
    want = mention.get("want", "any")
    under = mention.get("under")
    looking_for = WANT_WORDS.get(want, "anything")
    if under:
        looking_for += f" ({'of' if want == 'value' else 'under'} {UNDER_WORDS.get(under, under)})"
    ctx = mention.get("context") or {}
    fields = [("mention", mention.get("mention", "")), ("looking_for", looking_for)]
    for key in ("passage", "description", "source"):
        fields.append((key, ctx.get(key)))
    fields.append(("related", [r.get("name") for r in ctx.get("related") or []]))
    return _render(fields, "mention")


def candidate_text(card: Dict[str, Any]) -> str:
    signals = card.get("signals") or {}
    readings = card.get("readings")
    roles = card.get("roles")
    return _render(
        [
            ("names", card.get("names")),
            ("nature", card.get("nature")),
            ("category", card.get("category")),
            ("definition", card.get("definition")),
            ("collection", card.get("collection")),
            ("kinds", card.get("kinds")),
            ("kind chain", card.get("kindChain")),
            ("subtypes", card.get("subtypes")),
            (
                "readings",
                {"role1_first": readings.get("role1First", []), "role2_first": readings.get("role2First", [])}
                if readings
                else None,
            ),
            ("roles", {"role1": roles.get("role1"), "role2": roles.get("role2")} if roles else None),
            ("facts", card.get("facts")),
            (
                "signals",
                {
                    "found_by": signals.get("foundBy", []),
                    "name_closeness": signals.get("nameCloseness", 0),
                    "meaning_closeness": signals.get("meaningCloseness", 0),
                    "exact_name": signals.get("exactName", False),
                    "facts": signals.get("facts", 0),
                    "linked_to_related": signals.get("linkedToRelated", 0),
                },
            ),
        ]
    )
