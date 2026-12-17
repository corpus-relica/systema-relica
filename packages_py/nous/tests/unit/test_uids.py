"""NOUS's UID rules against @relica/types' edge-case table (#36)."""
import re
from pathlib import Path

import pytest

from src.uids import (
    is_draft_id,
    is_uid,
    not_a_uid_message,
    path_uid,
    uid_from_link,
    uid_order,
    uid_text,
)

EDGE_CASES = (
    Path(__file__).resolve().parents[4] / "packages" / "types" / "src" / "uid-edge-cases.ts"
)


def _edge_cases():
    """(uid, is it a UID) for each row of `UID_EDGE_CASES`: a row is a UID when
    it is temporary or stored (`...other`, `temp: true`, `stored: true`)."""
    rows = []
    text = EDGE_CASES.read_text()
    for match in re.finditer(r'\{\s*uid:\s*"([^"]*)",(.*?)\}', text, re.S):
        uid, rest = match.group(1), match.group(2)
        rows.append((uid, "...other" in rest or "temp: true" in rest or "stored: true" in rest))
    return rows


def test_the_table_is_read():
    rows = _edge_cases()
    assert len(rows) > 50
    assert ("#34E-1", True) in rows and ("007", False) in rows


@pytest.mark.parametrize("uid,expected", _edge_cases())
def test_is_uid_answers_as_relica_types_does(uid, expected):
    assert is_uid(uid) is expected


@pytest.mark.parametrize("value", [730000, 3.4, None, True, ["730000"]])
def test_a_value_that_is_not_text_is_never_a_uid(value):
    assert is_uid(value) is False
    assert uid_text(value) is None


def test_draft_ids_are_told_by_shape():
    assert is_draft_id("-1") and is_draft_id("-12")
    assert not is_draft_id("-0") and not is_draft_id("-01")
    assert not is_draft_id(-1) and not is_draft_id("1") and not is_draft_id("#-5")


def test_a_number_uid_is_encoded_in_a_path():
    assert path_uid("#34E-1") == "%2334E-1"
    assert path_uid("730044") == "730044"


def test_a_link_target_is_read_encoded_or_raw():
    assert uid_from_link("%2334E-1") == "#34E-1"
    assert uid_from_link("#34E-1") == "#34E-1"
    assert uid_from_link("1000000114") == "1000000114"
    assert uid_from_link("abc") is None
    assert uid_from_link("%23007") is None


def test_uid_order_is_lowest_uid_first_not_text_order():
    uids = ["1000000000", "#34E-1", "730000", "2850", "#5"]
    assert sorted(uids, key=uid_order) == ["2850", "730000", "1000000000", "#5", "#34E-1"]


def test_the_message_for_a_number_says_to_send_text():
    message = not_a_uid_message("uid", 730044)
    assert '"730044"' in message and "#34E-1" in message
