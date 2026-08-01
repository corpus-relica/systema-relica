"""The agent loop (#989).

Driven by a scripted fake model rather than a real one: what is under test is
the loop's handling of what a model emits — block-list content, parallel tool
calls, a turn that never converges — not whether an LLM reasons well. That is
what the golden questions are for.
"""

import pytest
from unittest.mock import MagicMock

from langchain_core.messages import AIMessage, ToolMessage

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


def agent():
    return NOUSAgent(registry=make_registry(), model=MagicMock(), checkpointer=MagicMock())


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

        def fake_create(model, tools, prompt=None, checkpointer=None, interrupt_before=None):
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


async def _run_with(updates, on_step=None, astream=None, thread_id="t"):
    """Run a turn against a scripted stream."""
    import src.agent.agent as agent_module

    if astream is None:

        async def astream(payload, config, stream_mode=None):
            for update in updates:
                yield update

    def fake_create(model, tools, prompt=None, checkpointer=None, interrupt_before=None):
        graph = MagicMock()
        graph.astream = astream
        return graph

    original = agent_module.create_react_agent
    agent_module.create_react_agent = fake_create
    try:
        return await agent().run(
            ctx=ToolContext(rest=MagicMock(), jwt="jwt"),
            message="what is this?",
            thread_id=thread_id,
            system_prompt="sys",
            on_step=on_step,
        )
    finally:
        agent_module.create_react_agent = original
