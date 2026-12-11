"""Which hit of a search the agent went on to use (#1204)."""

import json
from datetime import datetime, timezone

from src.agent.agent import AgentStep
from src.agent.results import TOOL_ERROR_PREFIX
from src.agent.search_tracker import SearchTracker

NOW = datetime(2026, 10, 2, 21, 0, tzinfo=timezone.utc)

BICYCLE = {
    "uid": "101",
    "name": "bicycle",
    "matchedName": "bike",
    "matchedVia": "1981",
    "nature": "kind",
    "category": "physical-object",
    "definition": "that has two wheels",
    "parents": [{"uid": "900", "name": "vehicle", "via": "1146"}],
}
BIKE_RACK = {**BICYCLE, "uid": "102", "name": "bike rack", "parents": []}


def call(tool, call_id, **args):
    return AgentStep(kind="tool_call", tool=tool, tool_call_id=call_id, args=args)


def result(tool, call_id, value):
    content = value if isinstance(value, str) else json.dumps(value)
    return AgentStep(kind="tool_result", tool=tool, tool_call_id=call_id, result=content)


def search(call_id, term, hits, **args):
    return [
        call("search_text", call_id, searchTerm=term, **args),
        result("search_text", call_id, {"hits": hits}),
    ]


def run(steps, answer=None):
    tracker = SearchTracker()
    for step in steps:
        tracker.step(step)
    tracker.answer(answer)
    return tracker.records("t1", now=NOW)


def test_a_later_lookup_of_a_hit_is_the_pick():
    (record,) = run(
        search("s1", "bike", [BICYCLE, BIKE_RACK]) + [call("get_model", "c2", uid="101")]
    )
    assert record == {
        "ts": "2026-10-02T21:00:00Z",
        "turn": "t1",
        "query": "bike",
        "kindUID": None,
        "valuesOf": None,
        "limit": None,
        "resultCount": 2,
        "vectors": None,
        "error": False,
        "picked": {
            "uid": "101",
            "name": "bicycle",
            "kindName": "vehicle",
            "rank": 1,
            "found": None,
        },
        "linkedInAnswer": [],
    }


def test_the_filter_and_limit_are_kept_as_sent():
    (record,) = run(search("s1", "bike", [BICYCLE], kindUID="730044", limit=5))
    assert (record["kindUID"], record["valuesOf"], record["limit"]) == ("730044", None, 5)


def test_a_pick_can_come_through_uids_or_an_environment_tool():
    (record,) = run(
        search("s1", "bike", [BICYCLE, BIKE_RACK])
        + [call("load_entities", "c2", uids=["555", "102"])]
    )
    assert record["picked"] == {
        "uid": "102",
        "name": "bike rack",
        "kindName": None,
        "rank": 2,
        "found": None,
    }


def test_only_the_first_lookup_counts():
    (record,) = run(
        search("s1", "bike", [BICYCLE, BIKE_RACK])
        + [call("load_entity", "c2", uid="102"), call("get_model", "c3", uid="101")]
    )
    assert record["picked"]["uid"] == "102"


def test_no_later_lookup_means_no_pick():
    (record,) = run(search("s1", "bike", [BICYCLE]) + [call("get_model", "c2", uid="555")])
    assert record["picked"] is None


def test_a_lookup_before_the_results_arrive_is_not_a_pick():
    # Two calls in one model message: the get_model can't have come from hits
    # it hadn't seen yet.
    steps = [
        call("search_text", "s1", searchTerm="bike"),
        call("get_model", "c2", uid="101"),
        result("search_text", "s1", {"hits": [BICYCLE]}),
    ]
    (record,) = run(steps)
    assert record["picked"] is None


def test_a_filter_uid_is_not_a_pick():
    (first, second) = run(
        search("s1", "vehicle", [BICYCLE]) + search("s2", "bike", [], kindUID="101")
    )
    assert first["picked"] is None


def test_unloading_is_not_a_pick():
    (record,) = run(search("s1", "bike", [BICYCLE]) + [call("unload_entity", "c2", uid="101")])
    assert record["picked"] is None


def test_the_most_recent_search_that_found_it_gets_the_pick():
    (first, second) = run(
        search("s1", "bike", [BICYCLE])
        + search("s2", "bicycle", [BICYCLE])
        + [call("get_model", "c3", uid="101")]
    )
    assert first["picked"] is None
    assert second["picked"]["uid"] == "101"


def test_a_failed_search_is_marked_and_has_no_count():
    steps = [
        call("search_text", "s1", searchTerm="bike"),
        result("search_text", "s1", f"{TOOL_ERROR_PREFIX}: search_text failed: 500"),
    ]
    (record,) = run(steps)
    assert (record["error"], record["resultCount"], record["picked"]) == (True, None, None)


def test_a_search_with_no_hits_counts_zero():
    (record,) = run(search("s1", "zzz", []))
    assert (record["error"], record["resultCount"]) == (False, 0)


def test_answer_links_to_hits_are_kept_apart_from_the_pick():
    (record,) = run(
        search("s1", "bike", [BICYCLE, BIKE_RACK]),
        answer="A [bicycle](entity:101) is not a [car](entity:777); see [bicycle](entity:101).",
    )
    assert record["picked"] is None
    assert record["linkedInAnswer"] == ["101"]


def test_records_say_nothing_about_who_asked():
    (record,) = run(search("s1", "bike", [BICYCLE]) + [call("get_model", "c2", uid="101")])
    assert set(record) == {
        "ts",
        "turn",
        "query",
        "kindUID",
        "valuesOf",
        "limit",
        "resultCount",
        "vectors",
        "error",
        "picked",
        "linkedInAnswer",
    }
    assert "that has two wheels" not in json.dumps(record)


def test_a_turn_without_searches_has_no_records():
    assert run([call("get_model", "c1", uid="101")], answer="done") == []


# #965: how the search found the pick, and whether meaning search ran.
def test_a_pick_says_whether_it_was_found_by_name_or_meaning():
    car = {**BICYCLE, "uid": "103", "name": "car", "found": "meaning"}
    steps = [
        call("search_text", "s1", searchTerm="passenger"),
        result(
            "search_text",
            "s1",
            {"hits": [car, {**BIKE_RACK, "found": "name"}], "retrieval": {"vectors": "used"}},
        ),
        call("get_model", "c2", uid="103"),
    ]
    (record,) = run(steps)
    assert record["vectors"] == "used"
    assert record["picked"]["found"] == "meaning"


def test_a_search_without_meaning_matches_says_so():
    steps = [
        call("search_text", "s1", searchTerm="bike"),
        result("search_text", "s1", {"hits": [BICYCLE], "retrieval": {"vectors": "unavailable"}}),
    ]
    (record,) = run(steps)
    assert record["vectors"] == "unavailable"


def test_a_number_uid_is_picked_and_linked_as_text():
    # #36: a number's UID is "#34E-1"; the answer links it encoded (#33).
    three_four = {"uid": "#34E-1", "name": "3.4", "parents": [{"uid": "928233", "name": "rational number with one decimal", "via": "1726"}]}
    (record,) = run(
        search("s1", "3.4", [three_four]) + [call("get_model", "c2", uid="#34E-1")],
        answer="It is [3.4](entity:%2334E-1), not [3.40](entity:%23340E-2).",
    )
    assert record["picked"]["uid"] == "#34E-1"
    assert record["linkedInAnswer"] == ["#34E-1"]


def test_a_link_that_is_not_a_uid_is_ignored():
    (record,) = run(search("s1", "bike", [BICYCLE]), answer="See [x](entity:abc) and [y](entity:%23007).")
    assert record["linkedInAnswer"] == []


def test_a_uid_sent_as_a_number_is_not_a_pick():
    (record,) = run(search("s1", "bike", [BICYCLE]) + [call("get_model", "c2", uid=101)])
    assert record["picked"] is None
