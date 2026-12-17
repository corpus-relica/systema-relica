"""Progress events (#989), against #987's declared contract.

The rule under test throughout: `summary` is a **rendering**, never a dump. A
cone read returns thousands of facts, and putting that on the wire would both
flood the UI and undo the point of summarizing environment diffs at all.
"""

import json
import pytest
from unittest.mock import AsyncMock, MagicMock

from src.agent.agent import AgentStep
from src.agent.progress import (
    MAX_SUMMARY,
    ProgressEmitter,
    render_args,
    summarize,
    to_event,
)


def call(tool="search_text", args=None, call_id="c1"):
    return AgentStep(kind="tool_call", tool=tool, tool_call_id=call_id, args=args or {})


def result(payload, tool="search_text", call_id="c1"):
    return AgentStep(kind="tool_result", tool=tool, tool_call_id=call_id, result=payload)


class TestSummaries:
    def test_a_call_reads_as_a_call(self):
        assert summarize(call(args={"searchTerm": "vehicle"})) == (
            "search_text(searchTerm='vehicle')"
        )

    def test_a_call_with_no_arguments(self):
        assert summarize(call(tool="get_environment_facts")) == "get_environment_facts()"

    def test_a_result_reads_as_a_count(self):
        assert summarize(result({"facts": [{}] * 47, "totalCount": 47})) == "47 results"

    def test_search_hits_are_counted(self):
        # search_text answers search:hybrid's hits (#1208).
        assert summarize(result({"hits": [{"uid": "1"}] * 10})) == "10 results"

    def test_one_result_is_singular(self):
        assert summarize(result({"facts": [{}], "totalCount": 1})) == "1 result"

    def test_a_thousand_fact_cone_is_a_count_not_a_dump(self):
        # The whole reason this module exists.
        step = result({"cone": [{"uid": i} for i in range(1027)]})

        summary = summarize(step)

        assert summary == "1027 results"
        assert len(summary) < 40

    def test_json_encoded_results_are_still_counted(self):
        # LangChain hands tool output back as a JSON string on ToolMessage, so
        # a naive implementation counts nothing and reports raw JSON instead.
        step = result(json.dumps({"facts": [{}] * 12, "totalCount": 12}))
        assert summarize(step) == "12 results"

    def test_a_tool_error_stays_visible_as_an_error(self):
        # Never smoothed into "0 results": under default-deny a forbidden read
        # returns nothing, so a failure rendered as emptiness is unrecoverable
        # information.
        step = result("TOOL_ERROR: search_text failed: Portal unreachable")
        assert summarize(step).startswith("TOOL_ERROR")

    def test_an_uncountable_result_is_truncated_not_dumped(self):
        step = result("x" * 5000)
        summary = summarize(step)
        assert len(summary) <= MAX_SUMMARY
        assert summary.endswith("…")

    def test_a_thought_is_its_text(self):
        step = AgentStep(kind="thought", text="I need the UID first.")
        assert summarize(step) == "I need the UID first."

    def test_an_empty_result_is_not_an_error(self):
        assert summarize(result({"facts": [], "totalCount": 0})) == "0 results"

    def test_entity_links_in_a_thought_read_as_names(self):
        # The final answer renders `[name](entity:UID)` as a link; a progress
        # line is plain text, where the markup would show raw.
        step = AgentStep(
            kind="thought",
            text="Found [Marc's kitchen](entity:1000000127) as part of [Apt 302](entity:1000000114).",
        )
        assert summarize(step) == "Found Marc's kitchen as part of Apt 302."

    def test_a_number_s_encoded_link_reads_as_its_name(self):
        # #36: a number's UID is "#34E-1", written encoded in a link (#33).
        step = AgentStep(kind="thought", text="It is [3.4](entity:%2334E-1), raw [3.4](entity:#34E-1) too.")
        assert summarize(step) == "It is 3.4, raw 3.4 too."


class TestArgumentRendering:
    def test_long_strings_are_clipped(self):
        rendered = render_args({"query": "a" * 500})
        assert len(rendered) < 200

    def test_long_lists_are_counted_not_listed(self):
        assert render_args({"uids": list(range(50))}) == "uids=[50 items]"

    def test_short_lists_survive_intact(self):
        assert render_args({"uids": ["1", "2"]}) == "uids=['1', '2']"

    def test_absent_values_are_dropped(self):
        # Optional parameters the model left unset are noise in a progress line.
        assert render_args({"searchTerm": "car", "page": None}) == "searchTerm='car'"

    def test_arguments_are_ordered_stably(self):
        rendered = render_args({"z": 1, "a": 2})
        assert rendered.index("a=") < rendered.index("z=")


class TestEventShape:
    def test_it_carries_the_contract_fields(self):
        event = to_event(call(args={"searchTerm": "car"}), "req-1", 1)

        assert event["requestId"] == "req-1"
        assert event["step"] == 1
        assert event["kind"] == "tool_call"
        assert event["tool"] == "search_text"
        assert event["toolCallId"] == "c1"
        assert event["args"] == {"searchTerm": "car"}
        assert isinstance(event["timestamp"], int)

    def test_a_result_carries_no_args(self):
        # Arguments belong on the call; a result's payload is what `summary`
        # exists to compress.
        event = to_event(result({"facts": []}), "req-1", 2)
        assert "args" not in event

    def test_a_thought_names_no_tool(self):
        event = to_event(AgentStep(kind="thought", text="thinking"), "req-1", 3)
        assert "tool" not in event
        assert event["kind"] == "thought"

    def test_the_tool_call_id_pairs_a_result_to_its_call(self):
        # Without it a UI cannot match them when the agent issues several calls
        # in one step — which it does.
        c = to_event(call(call_id="abc"), "req-1", 1)
        r = to_event(result({}, call_id="abc"), "req-1", 2)
        assert c["toolCallId"] == r["toolCallId"] == "abc"


@pytest.mark.asyncio
class TestEmitter:
    async def test_steps_are_numbered_from_one_without_gaps(self):
        # A client reads a gap as "something was lost", so the sequence has to
        # be trustworthy.
        server = MagicMock()
        server.send_progress_event = AsyncMock()
        emit = ProgressEmitter(server, "client-1", "req-1")

        for _ in range(4):
            await emit(call())

        steps = [c.args[1]["step"] for c in server.send_progress_event.call_args_list]
        assert steps == [1, 2, 3, 4]

    async def test_concurrent_turns_number_independently(self):
        # One emitter per turn: `step` is per-request, so a shared counter
        # would punch holes in both sequences.
        server = MagicMock()
        server.send_progress_event = AsyncMock()

        a = ProgressEmitter(server, "client-1", "req-a")
        b = ProgressEmitter(server, "client-2", "req-b")

        await a(call())
        await b(call())
        await a(call())

        sent = [c.args[1] for c in server.send_progress_event.call_args_list]
        assert [(e["requestId"], e["step"]) for e in sent] == [
            ("req-a", 1),
            ("req-b", 1),
            ("req-a", 2),
        ]

    async def test_nothing_is_emitted_without_a_correlation_id(self):
        # Portal routes by correlation id; without one it would have to
        # broadcast to every connected client (#987). Progress is a nicety,
        # cross-user disclosure is not.
        server = MagicMock()
        server.send_progress_event = AsyncMock()

        await ProgressEmitter(server, "client-1", None)(call())

        server.send_progress_event.assert_not_awaited()

    async def test_a_failed_emit_does_not_fail_the_turn(self):
        server = MagicMock()
        server.send_progress_event = AsyncMock(side_effect=RuntimeError("socket gone"))

        await ProgressEmitter(server, "client-1", "req-1")(call())  # must not raise
