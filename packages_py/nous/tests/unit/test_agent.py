"""The agent loop (#989).

Driven by a scripted fake model rather than a real one: what is under test is
the loop's handling of what a model emits — block-list content, parallel tool
calls, a turn that never converges — not whether an LLM reasons well. That is
what the golden questions are for.
"""

import json

import pytest
from unittest.mock import MagicMock

from langchain_core.messages import AIMessage, SystemMessage, ToolMessage

from src.agent.agent import NO_ANSWER, AgentStep, NOUSAgent
from src.tools import Tool, ToolContext, ToolRegistry

pytestmark = pytest.mark.asyncio


def make_registry():
    async def handler(ctx, **kwargs):
        return {"rows": 3}

    return ToolRegistry(
        [
            Tool(
                name="search_text",
                description="search",
                parameters={
                    "type": "object",
                    "properties": {"searchTerm": {"type": "string"}},
                    "required": ["searchTerm"],
                },
                handler=handler,
            )
        ]
    )


def agent(**kwargs):
    return NOUSAgent(
        registry=make_registry(), model=MagicMock(), checkpointer=MagicMock(), **kwargs
    )


def read(msg):
    """One message through the loop's reader."""
    return NOUSAgent._read(msg)


class TestFinalAnswer:
    async def test_a_plain_string_answer(self):
        assert read(AIMessage(content="A car is a physical object.")).answer == (
            "A car is a physical object."
        )

    async def test_anthropic_block_lists_are_flattened(self):
        # THE #987 bug, re-established here because it lived in the file #988
        # deleted. On Anthropic, content is a list of block dicts; passing it
        # through reached Viewfinder as an array and react-markdown rejected it
        # with "Unexpected value [object Object] for children prop".
        msg = AIMessage(
            content=[
                {"type": "text", "text": "A car "},
                {"type": "text", "text": "is a physical object."},
            ]
        )

        answer = read(msg).answer

        assert answer == "A car is a physical object."
        assert isinstance(answer, str)

    async def test_a_message_with_tool_calls_is_not_the_answer(self):
        msg = AIMessage(
            content="",
            tool_calls=[{"name": "search_text", "args": {"searchTerm": "car"}, "id": "c1"}],
        )
        assert read(msg).answer is None


class TestSteps:
    async def test_a_tool_call_becomes_a_step(self):
        msg = AIMessage(
            content="",
            tool_calls=[{"name": "search_text", "args": {"searchTerm": "car"}, "id": "c1"}],
        )

        steps = read(msg).steps

        assert [s.kind for s in steps] == ["tool_call"]
        assert steps[0].tool == "search_text"
        assert steps[0].tool_call_id == "c1"
        assert steps[0].args == {"searchTerm": "car"}

    async def test_reasoning_alongside_a_call_is_surfaced_as_a_thought(self):
        # The "why" behind the call the user is about to see.
        msg = AIMessage(
            content="I need the UID first.",
            tool_calls=[{"name": "search_text", "args": {}, "id": "c1"}],
        )

        steps = read(msg).steps

        assert [s.kind for s in steps] == ["thought", "tool_call"]
        assert steps[0].text == "I need the UID first."

    async def test_parallel_tool_calls_each_get_a_step(self):
        # Their ids are what let a UI pair results back to calls when several
        # are in flight at once.
        msg = AIMessage(
            content="",
            tool_calls=[
                {"name": "search_text", "args": {}, "id": "c1"},
                {"name": "get_model", "args": {}, "id": "c2"},
            ],
        )

        steps = read(msg).steps

        assert [s.tool_call_id for s in steps] == ["c1", "c2"]

    async def test_a_tool_result_becomes_a_step_paired_to_its_call(self):
        msg = ToolMessage(content="47 results", tool_call_id="c1", name="search_text")

        steps = read(msg).steps

        assert steps[0].kind == "tool_result"
        assert steps[0].tool_call_id == "c1"
        assert steps[0].result == "47 results"

    async def test_unknown_message_types_are_ignored(self):
        result = read({"not": "a message"})
        assert result.steps == [] and result.answer is None


class TestRun:
    async def test_a_full_turn_streams_steps_then_answers(self, monkeypatch):
        updates = [
            {
                "agent": {
                    "messages": [
                        AIMessage(
                            content="Looking that up.",
                            tool_calls=[
                                {"name": "search_text", "args": {"searchTerm": "car"}, "id": "c1"}
                            ],
                        )
                    ]
                }
            },
            {
                "tools": {
                    "messages": [
                        ToolMessage(content="47 results", tool_call_id="c1", name="search_text")
                    ]
                }
            },
            {"agent": {"messages": [AIMessage(content="A car is a physical object.")]}},
        ]

        turn = await _run_with(updates)

        assert turn.answer == "A car is a physical object."
        assert [s.kind for s in turn.steps] == ["thought", "tool_call", "tool_result"]

    async def test_steps_are_reported_as_they_happen(self):
        seen = []

        async def on_step(step: AgentStep):
            seen.append(step.kind)

        updates = [
            {"agent": {"messages": [AIMessage(content="", tool_calls=[{"name": "t", "args": {}, "id": "c1"}])]}},
            {"tools": {"messages": [ToolMessage(content="ok", tool_call_id="c1", name="t")]}},
            {"agent": {"messages": [AIMessage(content="done")]}},
        ]

        await _run_with(updates, on_step=on_step)

        # Streamed during the turn, not handed over in a batch at the end —
        # otherwise "progress" arrives after the thing it describes finished.
        assert seen == ["tool_call", "tool_result"]

    async def test_a_turn_that_says_nothing_still_answers(self):
        # An empty string renders as a blank reply, which reads as the system
        # being broken in a way the user cannot report.
        turn = await _run_with([])

        assert turn.answer == NO_ANSWER
        assert turn.answer.strip()

    async def test_the_thread_id_and_recursion_limit_reach_the_graph(self):
        captured = {}

        async def astream(payload, config, stream_mode=None):
            captured["config"] = config
            captured["stream_mode"] = stream_mode
            captured["payload"] = payload
            for _ in ():
                yield

        await _run_with([], astream=astream, thread_id="user-7")

        assert captured["config"]["configurable"]["thread_id"] == "user-7"
        # A tool loop that never converges burns the user's 15-minute
        # credential and their money, and produces nothing.
        assert captured["config"]["recursion_limit"] == 25
        # updates, not values or messages — per-step events need the deltas.
        assert captured["stream_mode"] == "updates"
        assert captured["payload"]["messages"][0]["content"] == "what is this?"

    async def test_the_interrupt_seam_is_threaded_through(self):
        # Unused while the toolset is read-only, but present: retrofitting an
        # interrupt into a loop built without one is the expensive version.
        captured = {}

        def fake_create(
            model, tools, prompt=None, checkpointer=None, interrupt_before=None, pre_model_hook=None
        ):
            captured["interrupt_before"] = interrupt_before
            captured["checkpointer"] = checkpointer
            graph = MagicMock()

            async def astream(*a, **kw):
                for _ in ():
                    yield

            graph.astream = astream
            return graph

        import src.agent.agent as agent_module

        original = agent_module.create_react_agent
        agent_module.create_react_agent = fake_create
        try:
            await agent().run(
                ctx=ToolContext(rest=MagicMock(), jwt="jwt"),
                message="hi",
                thread_id="t",
                system_prompt="sys",
                interrupt_before=["tools"],
            )
        finally:
            agent_module.create_react_agent = original

        assert captured["interrupt_before"] == ["tools"]
        # Interrupts are impossible without one, so the seam depends on it.
        assert captured["checkpointer"] is not None


class TestWhatEachCallCosts:
    """The cost shape: a cached, unchanging system prompt; the per-turn
    environment on the user's message; earlier turns shortened by a hook."""

    MARKER = {"type": "ephemeral"}

    async def test_the_system_prompt_carries_the_cache_marker(self):
        captured = {}

        await _run_with([], captured=captured, cache_control=self.MARKER)

        prompt = captured["prompt"]
        assert isinstance(prompt, SystemMessage)
        [block] = prompt.content
        assert block["text"] == "sys"
        assert block["cache_control"] == self.MARKER

    async def test_without_a_marker_the_prompt_is_plain_text(self):
        # Every non-Anthropic provider: the marker is an Anthropic field.
        captured = {}

        await _run_with([], captured=captured, cache_control=None)

        assert captured["prompt"] == "sys"

    async def test_the_environment_opens_the_user_message(self):
        captured = {}

        await _run_with([], captured=captured, context="# Right now\nSelected entity: 42")

        [message] = captured["payload"]["messages"]
        environment, question = message["content"]
        # Marked as NOUS's, so the model can tell it from what the user typed.
        assert environment["text"].startswith("<environment>")
        assert "Selected entity: 42" in environment["text"]
        assert question["text"] == "what is this?"

    async def test_the_system_prompt_is_the_same_whatever_the_environment(self):
        # The whole point of moving the header: nothing per-turn may reach the
        # cached prefix, or every turn re-pays the conversation behind it.
        first, second = {}, {}

        await _run_with([], captured=first, context="Environment: 3 facts loaded")
        await _run_with([], captured=second, context="Environment: 900 facts loaded")

        assert first["prompt"] == second["prompt"]
        assert first["payload"] != second["payload"]

    async def test_earlier_turns_are_shortened_by_the_hook(self):
        # The hook is built per turn with the agent's cache marker, so the
        # previous turn's end carries it (results.shrink_earlier_turns).
        from langchain_core.messages import HumanMessage

        captured = {}

        await _run_with([], captured=captured, cache_control=self.MARKER)

        hook = captured["pre_model_hook"]
        history = [
            HumanMessage(content="first"),
            AIMessage(content="an answer"),
            HumanMessage(content="second"),
        ]
        shown = hook({"messages": history})["llm_input_messages"]
        assert shown[1].content[-1]["cache_control"] == self.MARKER


class TestUsage:
    @staticmethod
    def ai(usage, **kwargs):
        return AIMessage(content=kwargs.pop("content", "done"), usage_metadata=usage, **kwargs)

    async def test_usage_is_totalled_over_the_turn(self):
        updates = [
            {
                "agent": {
                    "messages": [
                        self.ai(
                            {
                                "input_tokens": 7000,
                                "output_tokens": 120,
                                "total_tokens": 7120,
                                "input_token_details": {"cache_read": 0, "cache_creation": 6000},
                            },
                            content="",
                            tool_calls=[{"name": "t", "args": {}, "id": "c1"}],
                        )
                    ]
                }
            },
            {"tools": {"messages": [ToolMessage(content="ok", tool_call_id="c1", name="t")]}},
            {
                "agent": {
                    "messages": [
                        self.ai(
                            {
                                "input_tokens": 7500,
                                "output_tokens": 300,
                                "total_tokens": 7800,
                                "input_token_details": {
                                    "cache_read": 7000,
                                    "cache_creation": 0,
                                    "ephemeral_5m_input_tokens": 400,
                                },
                            }
                        )
                    ]
                }
            },
        ]

        turn = await _run_with(updates)

        usage = turn.usage
        assert usage.model_calls == 2
        assert usage.input_tokens == 14500
        assert usage.cache_read_tokens == 7000
        # Counted once whichever way LangChain reports the write.
        assert usage.cache_write_tokens == 6400
        assert usage.uncached_input_tokens == 1100
        assert usage.output_tokens == 420

    async def test_it_is_logged_as_counts_only(self, caplog):
        import logging

        caplog.set_level(logging.INFO, logger="src.agent.agent")
        updates = [
            {
                "agent": {
                    "messages": [
                        self.ai(
                            {
                                "input_tokens": 100,
                                "output_tokens": 5,
                                "total_tokens": 105,
                                "input_token_details": {"cache_read": 60},
                            },
                            content="a secret answer",
                        )
                    ]
                }
            }
        ]

        await _run_with(updates, thread_id="user-7")

        [line] = [r.getMessage() for r in caplog.records if "Turn usage" in r.getMessage()]
        assert "thread=user-7" in line
        assert "cache read 60" in line
        # Safe to leave on: the conversation itself never reaches the log.
        assert "a secret answer" not in line

    async def test_a_model_that_reports_no_usage_does_not_break_the_turn(self):
        turn = await _run_with([{"agent": {"messages": [AIMessage(content="done")]}}])

        assert turn.answer == "done"
        assert turn.usage.model_calls == 0


class FakeSearchLog:
    def __init__(self, enabled=True):
        self.enabled = enabled
        self.written = []

    def write(self, records):
        self.written.extend(records)


def search_then_lookup():
    """A turn that searches "bike", reads the second hit, then answers."""
    hits = {
        "hits": [
            {"uid": "101", "name": "bicycle", "parents": [{"uid": "900", "name": "vehicle", "via": 1146}]},
            {"uid": "102", "name": "bike rack", "parents": []},
        ]
    }
    return [
        {"agent": {"messages": [AIMessage(content="", tool_calls=[
            {"name": "search_text", "args": {"searchTerm": "bike", "kindUID": "730044"}, "id": "c1"}
        ])]}},
        {"tools": {"messages": [
            ToolMessage(content=json.dumps(hits), tool_call_id="c1", name="search_text")
        ]}},
        {"agent": {"messages": [AIMessage(content="", tool_calls=[
            {"name": "get_model", "args": {"uid": "102"}, "id": "c2"}
        ])]}},
        {"tools": {"messages": [ToolMessage(content="{}", tool_call_id="c2", name="get_model")]}},
        {"agent": {"messages": [AIMessage(content="See [bike rack](entity:102).")]}},
    ]


class TestSearchLog:
    """The turn's searches, written for search eval sets (#1204)."""

    async def test_each_search_is_written_with_its_pick(self):
        log = FakeSearchLog()

        turn = await _run_with(search_then_lookup(), search_log=log)

        assert turn.answer == "See [bike rack](entity:102)."
        (record,) = log.written
        assert record["query"] == "bike"
        assert record["kindUID"] == "730044"
        assert record["resultCount"] == 2
        assert record["picked"] == {
            "uid": "102",
            "name": "bike rack",
            "kindName": None,
            "rank": 2,
            "found": None,
        }
        assert record["linkedInAnswer"] == ["102"]
        assert len(record["turn"]) == 32

    async def test_the_record_does_not_say_who_asked(self):
        log = FakeSearchLog()

        await _run_with(search_then_lookup(), search_log=log, thread_id="user-36")

        (record,) = log.written
        assert "user-36" not in json.dumps(record)
        assert "what is this?" not in json.dumps(record)

    async def test_a_disabled_log_gets_nothing(self):
        log = FakeSearchLog(enabled=False)

        await _run_with(search_then_lookup(), search_log=log)

        assert log.written == []

    async def test_a_turn_without_searches_writes_nothing(self):
        log = FakeSearchLog()

        await _run_with([{"agent": {"messages": [AIMessage(content="done")]}}], search_log=log)

        assert log.written == []

    async def test_a_tracking_failure_never_fails_the_turn(self, monkeypatch, caplog):
        from src.agent.search_tracker import SearchTracker

        def broken(self, step):
            raise RuntimeError("boom")

        monkeypatch.setattr(SearchTracker, "step", broken)
        log = FakeSearchLog()

        turn = await _run_with(search_then_lookup(), search_log=log)

        assert turn.answer == "See [bike rack](entity:102)."
        assert "search tracking failed" in caplog.text


async def _run_with(
    updates,
    on_step=None,
    astream=None,
    thread_id="t",
    captured=None,
    context=None,
    **agent_kwargs,
):
    """Run a turn against a scripted stream.

    `captured`, when given, receives what the graph was built and run with.
    """
    import src.agent.agent as agent_module

    captured = captured if captured is not None else {}

    if astream is None:

        async def astream(payload, config, stream_mode=None):
            captured["payload"] = payload
            for update in updates:
                yield update

    def fake_create(
        model, tools, prompt=None, checkpointer=None, interrupt_before=None, pre_model_hook=None
    ):
        captured["prompt"] = prompt
        captured["pre_model_hook"] = pre_model_hook
        graph = MagicMock()
        graph.astream = astream
        return graph

    original = agent_module.create_react_agent
    agent_module.create_react_agent = fake_create
    try:
        return await agent(**agent_kwargs).run(
            ctx=ToolContext(rest=MagicMock(), jwt="jwt"),
            message="what is this?",
            thread_id=thread_id,
            system_prompt="sys",
            on_step=on_step,
            context=context,
        )
    finally:
        agent_module.create_react_agent = original
