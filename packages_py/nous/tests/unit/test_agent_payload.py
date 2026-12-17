"""The request Anthropic actually receives, across three turns.

Everything here is real — LangGraph's loop and checkpointer, the tool bridge,
the shortening hook, and langchain-anthropic's request formatting — except the
network call, which records the request payload instead of sending it. The
other agent tests double the graph; this one exists because the cost changes
only work if the bytes on the wire come out right, and only the real stack can
say that:

  * the system prompt and tools are byte-identical between turns (cached);
  * the automatic cache marker is on the request and the explicit one on the
    system prompt;
  * the environment rides in the user's message;
  * fact rows arrive compacted, and an earlier turn's result arrives
    shortened, with that turn's thinking removed.
"""

from typing import Any, List

import pytest
import pytest_asyncio
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from pydantic import Field

from src.agent.agent import NOUSAgent
from src.agent.results import EARLIER_ENVIRONMENT, KEEP_UNDER_CHARS
from src.tools import Tool, ToolContext, ToolRegistry

pytestmark = pytest.mark.asyncio

MARKER = {"type": "ephemeral"}


class RecordingAnthropic(ChatAnthropic):
    """ChatAnthropic that renders each request and answers from a script."""

    script: List[AIMessage] = Field(default_factory=list)
    payloads: List[dict] = Field(default_factory=list)

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs: Any):
        self.payloads.append(self._get_request_payload(messages, stop=stop, **kwargs))
        return ChatResult(generations=[ChatGeneration(message=self.script.pop(0))])

    def _generate(self, messages, stop=None, run_manager=None, **kwargs: Any):
        raise AssertionError("the agent runs async; nothing should call this")


def related_facts_registry():
    """One read tool returning full-width Portal rows, 30 of them."""

    async def handler(ctx, **kwargs):
        return {
            "facts": [
                {
                    "fact_uid": str(5000 + i),
                    "lh_object_uid": str(1000 + i),
                    "lh_object_name": f"district {i}",
                    "rel_type_uid": "1190",
                    "rel_type_name": "is a part of",
                    "rh_object_uid": "1000003765",
                    "rh_object_name": "San Francisco",
                    "author": "someone@example.com",
                    "collection_name": "Marc's Facts",
                    "approval_status": "accepted",
                    "effective_from": "2026-03-30T17:27:53.773Z",
                    "partial_definition": "",
                }
                for i in range(30)
            ],
            "totalCount": 30,
        }

    return ToolRegistry(
        [
            Tool(
                name="get_all_related_facts",
                description="facts about an entity",
                parameters={
                    "type": "object",
                    "properties": {"uid": {"type": "integer"}},
                    "required": ["uid"],
                },
                handler=handler,
            )
        ]
    )


def without_markers(value):
    """`value` with every cache marker removed, for comparing prefixes."""
    if isinstance(value, dict):
        return {k: without_markers(v) for k, v in value.items() if k != "cache_control"}
    if isinstance(value, list):
        return [without_markers(v) for v in value]
    return value


def tool_results(payload):
    return [
        block
        for message in payload["messages"]
        if isinstance(message["content"], list)
        for block in message["content"]
        if block.get("type") == "tool_result"
    ]


def result_text(block):
    content = block["content"]
    return content if isinstance(content, str) else "".join(c["text"] for c in content)


@pytest_asyncio.fixture
async def turns():
    """Three turns; the third checks what the second cached."""
    model = RecordingAnthropic(model="claude-sonnet-5", api_key="test", model_kwargs={"cache_control": MARKER})
    model.script = [
        # Turn 1: think, call the tool, then answer.
        AIMessage(
            content=[
                {"type": "thinking", "thinking": "need the parts", "signature": "sig-1"},
                {"type": "text", "text": "Reading its parts."},
            ],
            tool_calls=[{"name": "get_all_related_facts", "args": {"uid": "1000003765"}, "id": "c1"}],
        ),
        AIMessage(content="San Francisco has 30 districts."),
        # Turn 2: answer straight away.
        AIMessage(content="The first one is district 0."),
        # Turn 3: likewise.
        AIMessage(content="Yes."),
    ]
    agent = NOUSAgent(registry=related_facts_registry(), model=model, cache_control=MARKER)
    ctx = ToolContext(rest=None, jwt="jwt")

    await agent.run(
        ctx=ctx,
        message="what are the parts of San Francisco?",
        thread_id="u1",
        system_prompt="SYSTEM PROMPT",
        context="# Right now\nEnvironment: 0 facts loaded",
    )
    await agent.run(
        ctx=ctx,
        message="which is the first?",
        thread_id="u1",
        system_prompt="SYSTEM PROMPT",
        context="# Right now\nNo changes to the environment.",
    )
    await agent.run(
        ctx=ctx,
        message="is it the biggest?",
        thread_id="u1",
        system_prompt="SYSTEM PROMPT",
        context="# Right now\nNo changes to the environment, again.",
    )
    return model.payloads


class TestTheRequestOnTheWire:
    async def test_four_model_calls_were_made(self, turns):
        # Turn 1: two (a tool round, then the answer). Turns 2 and 3: one each.
        assert len(turns) == 4

    async def test_both_cache_markers_are_present(self, turns):
        for payload in turns:
            assert payload["cache_control"] == MARKER
            [system] = payload["system"]
            assert system["text"] == "SYSTEM PROMPT"
            assert system["cache_control"] == MARKER

    async def test_the_cached_prefix_is_identical_across_turns(self, turns):
        first, _, later, _ = turns
        assert later["system"] == first["system"]
        assert later["tools"] == first["tools"]

    async def test_the_environment_rides_in_the_users_message(self, turns):
        first_user = turns[0]["messages"][0]
        environment, question = first_user["content"]
        assert environment["text"].startswith("<environment>")
        assert "Environment: 0 facts loaded" in environment["text"]
        assert question["text"] == "what are the parts of San Francisco?"

    async def test_the_conversation_only_grows_within_a_turn(self, turns):
        # Within a turn nothing is rewritten, so every step reads the last.
        first, second = turns[:2]
        assert second["messages"][: len(first["messages"])] == first["messages"]

    async def test_an_earlier_environment_block_is_cut_to_one_line(self, turns):
        # Every turn carries the current contents, so an earlier copy is only
        # ever out of date. The question itself is kept.
        first, _, later = turns[:3]
        environment, question = later["messages"][0]["content"]
        assert environment["text"] == EARLIER_ENVIRONMENT
        assert question == first["messages"][0]["content"][1]

    async def test_the_latest_message_carries_the_current_environment(self, turns):
        environment, question = turns[2]["messages"][-1]["content"]
        assert "No changes to the environment." in environment["text"]
        assert question["text"] == "which is the first?"

    async def test_the_previous_turn_ends_with_a_cache_marker(self, turns):
        # The read point the next turn needs: shortening rewrites the
        # previous turn at each boundary, but not what came before it.
        later = turns[2]
        end_of_turn_one = later["messages"][-2]
        assert end_of_turn_one["role"] == "assistant"
        assert end_of_turn_one["content"][-1]["text"] == "San Francisco has 30 districts."
        assert end_of_turn_one["content"][-1]["cache_control"] == MARKER

    async def test_the_marked_history_is_resent_byte_for_byte(self, turns):
        # The property the marker depends on: turn 3 re-sends everything up to
        # the end of turn 1 exactly as turn 2 did (markers aside, which move
        # and are not part of the cache key). If it differed, the read point
        # would never be hit and every turn would re-write the history.
        turn_two, turn_three = turns[2], turns[3]
        upto = len(turn_two["messages"]) - 1  # everything before turn 2's question
        assert without_markers(turn_three["messages"][:upto]) == without_markers(
            turn_two["messages"][:upto]
        )

    async def test_fact_rows_arrive_compacted(self, turns):
        [block] = tool_results(turns[1])
        text = result_text(block)
        assert "district 0" in text
        assert "someone@example.com" not in text
        assert "approval_status" not in text

    async def test_this_turns_thinking_goes_back_unchanged(self, turns):
        assistant = turns[1]["messages"][1]
        assert assistant["role"] == "assistant"
        assert assistant["content"][0]["type"] == "thinking"
        assert assistant["content"][0]["signature"] == "sig-1"

    async def test_an_earlier_result_arrives_shortened(self, turns):
        [block] = tool_results(turns[2])
        text = result_text(block)
        assert len(text) < KEEP_UNDER_CHARS
        assert text.startswith("[Shortened")
        assert "San Francisco (1000003765)" in text
        # Still paired with its call.
        assert block["tool_use_id"] == "c1"

    async def test_an_earlier_turns_thinking_is_removed(self, turns):
        earlier_assistant = turns[2]["messages"][1]
        types = [block["type"] for block in earlier_assistant["content"]]
        assert "thinking" not in types
        assert "tool_use" in types
