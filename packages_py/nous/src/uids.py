"""Relica's identifiers, as NOUS handles them (#36): every UID is text.

A UID is either digits ("730000"; the temporary ones are "1" to "99") or `#` and
a number as written ("#34E-1" is 3.4, "#340E-2" is 3.40, a different number;
#28, docs/dev/MDR/MDR-003-gellish-number-uids.md). The rules are
`@relica/types`' (`uid.ts`, `uid-predicates.ts`, `temp-uids.ts`); this module
copies the few NOUS needs, and `tests/unit/test_uids.py` checks it against that
package's edge-case table, so the two can't drift.

Never turn a UID into a number: "1000000000" sorts before "730000" as text, and
`int("#34E-1")` fails. Portal refuses a UID sent as a JSON number (#32), so what
NOUS sends is text too.
"""
import re
from typing import Any, Iterable, List, Optional, Tuple
from urllib.parse import quote, unquote

MAX_DIGIT_UID = "9007199254740991"
DIGIT_UID = re.compile(r"[1-9][0-9]{0,15}")
NUMBER_UID = re.compile(r"#(?:0|-?[1-9][0-9]{0,39})(?:E-[1-9][0-9]?)?")
# A modelling session's draft: negative text, "-1", "-2", … (#31). Not a UID.
DRAFT_ID = re.compile(r"-[1-9][0-9]*")

# How a tool's input schema describes a UID to the model.
UID_DESCRIPTION = (
    'Text: digits ("730044"), or # and a number for a number value '
    '("#34E-1" is 3.4).'
)


def is_digit_uid(value: Any) -> bool:
    return (
        isinstance(value, str)
        and DIGIT_UID.fullmatch(value) is not None
        and (len(value) < len(MAX_DIGIT_UID) or value <= MAX_DIGIT_UID)
    )


def is_number_uid(value: Any) -> bool:
    """A `#` number in its canonical form (#28): "#34E-1", never "#3.4" or "#007"."""
    return isinstance(value, str) and NUMBER_UID.fullmatch(value) is not None


def is_uid(value: Any) -> bool:
    """Whether `value` is a UID: digit text or a `#` number. A number is not."""
    return is_digit_uid(value) or is_number_uid(value)


def is_draft_id(value: Any) -> bool:
    """Whether `value` is a session draft's id ("-1", "-2", …), told by shape only."""
    return isinstance(value, str) and DRAFT_ID.fullmatch(value) is not None


def path_uid(uid: str) -> str:
    """A UID as it goes into a URL path or query: `#` starts the fragment, so a
    bare "/model/#34E-1" leaves as "/model/" with the UID cut off. Portal
    decodes "/model/%2334E-1" back to "#34E-1"; a digit UID is unchanged."""
    return quote(uid, safe="")


def uid_from_link(target: str) -> Optional[str]:
    """The UID in an entity link's target, written encoded ("%2334E-1") or raw;
    None when it isn't one."""
    uid = unquote(target)
    return uid if is_uid(uid) else None


def uid_order(uid: Any) -> Tuple[int, int, str]:
    """A sort key for "lowest UID first", `compareUids`' order: digit UIDs before
    `#` numbers, then shorter first, then as text (so "730000" before
    "1000000000"). It orders identifiers, not values: use it to make an answer
    stable, never to compare quantities. Anything that isn't text sorts last."""
    if not isinstance(uid, str):
        return (2, 0, "")
    return (1 if uid.startswith("#") else 0, len(uid), uid)


def uid_text(value: Any) -> Optional[str]:
    """A UID read from data NOUS was handed (Portal's answers, Clarity2's view
    models): the text itself when it is a UID, else None. A JSON number is not a
    UID, so it is never converted."""
    return value if is_uid(value) else None


def uids_in(values: Iterable[Any]) -> List[str]:
    return [v for v in values if is_uid(v)]


def not_a_uid_message(name: str, value: Any) -> str:
    """What a tool tells the model when it passes something that isn't a UID."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return (
            f'{name} must be text, not a number: send "{value}" in quotes. '
            f"{UID_DESCRIPTION}"
        )
    return f"{name} is not a UID: {value!r}. {UID_DESCRIPTION}"
