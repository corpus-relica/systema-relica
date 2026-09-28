"""Binding the read tools to LangChain (#989).

Two properties carry weight:

  * **Contexts must not bleed.** Binding is per turn precisely so one user's
    question cannot be answered in another user's collection scope.
  * **A failed tool call must not look like an empty one.** Under default-deny
    an unauthorized read succeeds and returns nothing, so the two are otherwise
    indistinguishable — and a model told nothing went wrong will report that
    the graph is empty.
"""

import pytest
from unittest.mock import MagicMock

from src.agent.tool_bridge import TOOL_ERROR_PREFIX, bind_tools
from src.tools import Tool, ToolContext, ToolRegistry
from src.transport.errors import PortalRequestError

pytestmark = pytest.mark.asyncio


def make_tool(name="search_text", handler=None):
    async def default(ctx, **kwargs):
        return {"tool": name, "jwt": ctx.jwt, "args": kwargs}

    return Tool(
        name=name,
        description=f"description of {name}",
        parameters={
            "type": "object",
            "properties": {
                "searchTerm": {"type": "string"},
                "page": {"type": "integer"},
            },
            "required": ["searchTerm"],
        },
        handler=handler or default,
    )


def ctx_for(jwt="jwt-a", user="7"):
    return ToolContext(rest=MagicMock(), jwt=jwt, user_id=user)


class TestBinding:
    async def test_every_registry_tool_is_bound(self):
        registry = ToolRegistry([make_tool("a"), make_tool("b"), make_tool("c")])

        bound = bind_tools(registry, ctx_for())

        assert [t.name for t in bound] == ["a", "b", "c"]

    async def test_schema_comes_from_the_registry(self):
        # The registry stays the single definition of each tool's shape —
        # restating it here would be a second source of truth to drift.
        registry = ToolRegistry([make_tool()])
        bound = bind_tools(registry, ctx_for())[0]

        assert set(bound.args) == {"searchTerm", "page"}
        assert bound.description == "description of search_text"

    async def test_call_reaches_the_handler_with_its_arguments(self):
        registry = ToolRegistry([make_tool()])
        bound = bind_tools(registry, ctx_for(jwt="jwt-a"))[0]

        result = await bound.ainvoke({"searchTerm": "vehicle", "page": 2})

        assert result["tool"] == "search_text"
        assert result["args"] == {"searchTerm": "vehicle", "page": 2}


class TestContextIsolation:
    async def test_each_binding_carries_its_own_credential(self):
        registry = ToolRegistry([make_tool()])

        alice = bind_tools(registry, ctx_for(jwt="jwt-alice", user="1"))[0]
        bob = bind_tools(registry, ctx_for(jwt="jwt-bob", user="2"))[0]

        # Interleaved deliberately: concurrent turns are the case that matters.
        a1 = await alice.ainvoke({"searchTerm": "x"})
        b1 = await bob.ainvoke({"searchTerm": "x"})
        a2 = await alice.ainvoke({"searchTerm": "y"})

        assert a1["jwt"] == "jwt-alice"
        assert b1["jwt"] == "jwt-bob"
        assert a2["jwt"] == "jwt-alice"

    async def test_the_registry_itself_holds_no_credential(self):
        # If it did, binding per turn would buy nothing.
        registry = ToolRegistry([make_tool()])
        assert not hasattr(registry, "jwt")
        assert not any("jwt" in vars(t) for t in registry.all())


class TestResultsAreCompacted:
    """Fact rows are cut to what they mean at the one place they enter the
    model's context — about 1.3 KB a row down to the triple plus any optional
    meaning. The registry itself still returns full rows."""

    ROW = {
        "fact_uid": 2000002112,
        "lh_object_uid": 1000003765,
        "lh_object_name": "San Francisco",
        "rel_type_uid": 1225,
        "rel_type_name": "is classified as a",
        "rh_object_uid": 700008,
        "rh_object_name": "city",
        "partial_definition": "a city in California",
        "full_definition": "",
        "uom_uid": None,
        "author": "someone@example.com",
        "collection_uid": 1000000000,
        "collection_name": "Marc's Facts",
        "approval_status": "accepted",
        "effective_from": "2026-03-30T17:27:53.773Z",
        "lh_cardinalities": "",
    }

    async def test_fact_rows_reach_the_model_compacted(self):
        async def related(ctx, **kwargs):
            return {"facts": [dict(self.ROW)], "totalCount": 1}

        bound = bind_tools(ToolRegistry([make_tool(handler=related)]), ctx_for())[0]

        result = await bound.ainvoke({"searchTerm": "x"})

        [fact] = result["facts"]
        assert fact == {
            "fact_uid": 2000002112,
            "lh_object_uid": 1000003765,
            "lh_object_name": "San Francisco",
            "rel_type_uid": 1225,
            "rel_type_name": "is classified as a",
            "rh_object_uid": 700008,
            "rh_object_name": "city",
            "partial_definition": "a city in California",
        }
        # Counts and other non-row fields pass through untouched.
        assert result["totalCount"] == 1

    async def test_the_registry_itself_still_returns_full_rows(self):
        # Grounding and the definition generator read through the registry,
        # not the bridge, and must keep every column.
        async def related(ctx, **kwargs):
            return {"facts": [dict(self.ROW)]}

        registry = ToolRegistry([make_tool(handler=related)])
        bind_tools(registry, ctx_for())

        raw = await registry.invoke("search_text", ctx_for(), {"searchTerm": "x"})

        assert raw["facts"][0]["author"] == "someone@example.com"


class TestFailureIsVisible:
    async def test_a_portal_error_is_returned_marked_not_raised(self):
        async def boom(ctx, **kwargs):
            raise PortalRequestError("Portal 'search' failed: upstream exploded")

        registry = ToolRegistry([make_tool(handler=boom)])
        bound = bind_tools(registry, ctx_for())[0]

        result = await bound.ainvoke({"searchTerm": "x"})

        # Returned so the agent can recover — a different tool, a narrower
        # query — rather than losing everything established so far this turn.
        assert isinstance(result, str)
        assert result.startswith(TOOL_ERROR_PREFIX)
        assert "upstream exploded" in result

    async def test_an_error_is_distinguishable_from_an_empty_result(self):
        async def empty(ctx, **kwargs):
            return []

        async def boom(ctx, **kwargs):
            raise PortalRequestError("nope")

        registry = ToolRegistry(
            [make_tool("ok", handler=empty), make_tool("bad", handler=boom)]
        )
        # By name, not by position — the registry orders its tools
        # alphabetically, so unpacking positionally silently swaps them.
        bound = {t.name: t for t in bind_tools(registry, ctx_for())}
        ok, bad = bound["ok"], bound["bad"]

        empty_result = await ok.ainvoke({"searchTerm": "x"})
        error_result = await bad.ainvoke({"searchTerm": "x"})

        # The distinction the whole chain rests on: under default-deny a
        # forbidden read returns [] rather than failing, so if failures also
        # rendered as "nothing", the model could never tell "there is none of
        # that" from "I could not look".
        assert empty_result == []
        assert TOOL_ERROR_PREFIX not in str(empty_result)
        assert TOOL_ERROR_PREFIX in error_result

    async def test_an_empty_result_survives_compaction_as_empty(self):
        async def empty(ctx, **kwargs):
            return {"facts": [], "totalCount": 0}

        bound = bind_tools(ToolRegistry([make_tool(handler=empty)]), ctx_for())[0]

        assert await bound.ainvoke({"searchTerm": "x"}) == {"facts": [], "totalCount": 0}

    async def test_failures_are_logged_not_only_handed_to_the_model(self, caplog):
        async def boom(ctx, **kwargs):
            raise PortalRequestError("nope")

        registry = ToolRegistry([make_tool(handler=boom)])
        bound = bind_tools(registry, ctx_for())[0]

        await bound.ainvoke({"searchTerm": "x"})

        assert any("failed" in r.getMessage() for r in caplog.records)
