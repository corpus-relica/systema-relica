"""Environment management tools (#995).

Three things worth pinning beyond "each tool calls its endpoint":

  * **The two registries stay separate.** `build_registry()` must not acquire
    environment tools — the definition generator uses it, and generating a
    definition must not move the user's screen as a side effect.
  * **Still no GRAPH writes.** The read-only boundary moved, and the guard has
    to move with it rather than quietly stop meaning anything: environment
    management is allowed, fact submission and method invocation are not.
  * **REST, not the WebSocket session.** That is the whole reason a graph
    delete is unreachable rather than merely untooled, and it is invisible
    unless something checks.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock

from src.tools import (
    ENVIRONMENT_TOOLS,
    ToolContext,
    build_agent_registry,
    build_registry,
)

EXPECTED_ENVIRONMENT = {
    "load_entity",
    "load_entities",
    "load_all_related_facts",
    "load_subtypes_cone",
    "unload_entity",
    "unload_entities",
    "select_entity",
    "select_fact",
    "clear_environment",
}


@pytest.fixture
def rest():
    client = MagicMock()
    client.get = AsyncMock(return_value={"ok": True})
    client.post = AsyncMock(return_value={"ok": True})
    return client


@pytest.fixture
def ctx(rest):
    return ToolContext(rest=rest, jwt="jwt-abc", user_id="7")


class TestRegistrySeparation:
    def test_the_nine(self):
        assert {t.name for t in ENVIRONMENT_TOOLS} == EXPECTED_ENVIRONMENT

    def test_read_registry_does_not_acquire_them(self):
        # The definition generator builds this one. Widening it would let the
        # ✨ button load things into the user's environment as a side effect.
        assert not EXPECTED_ENVIRONMENT & set(build_registry().names())

    def test_agent_registry_has_both_categories(self):
        names = set(build_agent_registry().names())
        assert EXPECTED_ENVIRONMENT <= names
        assert "get_model" in names  # reads are still there


class TestNoGraphWrites:
    def test_agent_registry_has_no_graph_write(self):
        # #989's guard tested the read-only boundary. That boundary moved, so
        # this replaces it rather than being dropped: what must stay impossible
        # is a write to the SHARED GRAPH, which is #992's and not this issue's.
        #
        # Matched per name token, not as substrings — "load_all_related_facts"
        # contains "relate" and changes nothing about what is true.
        graph_write_verbs = {
            "submit", "delete", "relate", "unrelate", "persist", "invoke",
            "create", "destroy", "scaffold", "patch", "write",
        }
        for name in build_agent_registry().names():
            offending = graph_write_verbs & set(name.split("_"))
            assert not offending, f"{name} looks like a graph write: {offending}"


class TestTransport:
    @pytest.mark.asyncio
    async def test_all_nine_go_over_rest_post(self, ctx, rest):
        # Not the WebSocket session NOUS already holds: `_call` takes any
        # action string, so the socket would put `user:deleteEntity` one string
        # away. Over REST no such route exists.
        registry = build_agent_registry()
        args = {
            "load_entity": {"uid": "1"},
            "load_entities": {"uids": ["1", "2"]},
            "load_all_related_facts": {"uid": "1"},
            "load_subtypes_cone": {"uid": "1"},
            "unload_entity": {"uid": "1"},
            "unload_entities": {"uids": ["1", "2"]},
            "select_entity": {"uid": "1"},
            "select_fact": {"uid": "2000000001"},
            "clear_environment": {},
        }

        for name, kwargs in args.items():
            rest.post.reset_mock()
            rest.get.reset_mock()
            await registry.invoke(name, ctx, kwargs)

            assert rest.post.await_count == 1, f"{name} did not POST"
            assert rest.get.await_count == 0, f"{name} used GET"
            path = rest.post.await_args.args[0]
            assert path.startswith("/environment/"), f"{name} posted to {path}"

    @pytest.mark.asyncio
    async def test_credential_rides_the_call(self, ctx, rest):
        # Two users' turns overlap. A credential held anywhere longer-lived
        # would let one user's scope move another user's environment.
        await build_agent_registry().invoke("load_entity", ctx, {"uid": "42"})
        assert rest.post.await_args.args[1] == "jwt-abc"


class TestResultsCarryTheChangeNotTheEnvironment:
    """Aperture answers every load and unload with the whole environment as it
    stands afterwards. Handed to the model, that is a second full copy of its
    working memory in every later call of the turn."""

    APERTURE_ANSWER = {
        "success": True,
        "facts": [{"fact_uid": "5", "lh_object_uid": "1", "rel_type_uid": "1190", "rh_object_uid": "2"}],
        "environment": {
            "id": "env-1",
            "facts": [{"fact_uid": i} for i in range(77)],
            "selectedEntityId": "1",
        },
    }

    @pytest.mark.asyncio
    async def test_all_nine_drop_the_environment_and_keep_a_count(self, ctx, rest):
        rest.post = AsyncMock(return_value=dict(self.APERTURE_ANSWER))
        registry = build_agent_registry()

        for name in EXPECTED_ENVIRONMENT:
            tool = registry.get(name)
            args = {key: (["1"] if spec.get("type") == "array" else "1")
                    for key, spec in tool.parameters["properties"].items()}
            result = await registry.invoke(name, ctx, args)

            assert "environment" not in result, name
            assert result["environmentFactCount"] == 77, name
            # What the change itself did is kept.
            assert result["facts"] == self.APERTURE_ANSWER["facts"], name
            assert result["success"] is True

    @pytest.mark.asyncio
    async def test_a_big_load_repeats_a_few_facts_and_the_true_count(self, ctx, rest):
        # #999: a 970002 cone load handed the model every fact it loaded.
        from src.tools.shaping import LOAD_ECHO_LIMIT, MAX_RESULT_CHARS, size_of

        loaded = [
            {
                "fact_uid": str(2000000000 + i),
                "lh_object_uid": str(1000 + i),
                "lh_object_name": f"kind {i}",
                "rel_type_uid": "1146",
                "rel_type_name": "is a specialization of",
                "rh_object_uid": "970002",
                "rh_object_name": "information",
                "partial_definition": "a definition " * 20,
            }
            for i in range(4_000)
        ]
        rest.post = AsyncMock(return_value={"success": True, "facts": loaded})

        result = await build_agent_registry().invoke("load_subtypes_cone", ctx, {"uid": "970002"})

        assert len(result["facts"]) == LOAD_ECHO_LIMIT
        assert result["facts"][0]["fact_uid"] == "2000000000"
        assert result["totalCount"] == 4_000
        assert result["truncated"] is True
        assert "loaded 4000 facts" in result["note"]
        assert "get_environment_facts" in result["note"]
        assert size_of(result) <= MAX_RESULT_CHARS

    @pytest.mark.asyncio
    async def test_a_big_unload_says_unloaded(self, ctx, rest):
        rest.post = AsyncMock(
            return_value={"success": True, "facts": [{"fact_uid": i} for i in range(80)]}
        )
        result = await build_agent_registry().invoke("unload_entity", ctx, {"uid": "1"})
        assert "unloaded 80 facts" in result["note"]

    def test_a_nested_answer_is_trimmed_too(self):
        from src.tools.environment_tools import without_environment

        trimmed = without_environment({"success": True, "data": dict(self.APERTURE_ANSWER)})

        assert "environment" not in trimmed["data"]
        assert trimmed["data"]["environmentFactCount"] == 77

    def test_an_answer_without_an_environment_passes_through(self):
        from src.tools.environment_tools import without_environment

        assert without_environment({"selectedEntity": "42"}) == {"selectedEntity": "42"}
        assert without_environment("TOOL_ERROR: x") == "TOOL_ERROR: x"


class TestDoctrine:
    # The prose IS the guard against a cone eating the context window — there
    # is no size cap, by decision (ADR-027 §4). If it stops saying so, nothing
    # else stops it.
    def test_cone_is_discouraged(self):
        cone = build_agent_registry().get("load_subtypes_cone")
        assert "SPARINGLY" in cone.description
        assert "load_all_related_facts" in cone.description

    def test_clear_warns_it_is_irreversible(self):
        clear = build_agent_registry().get("clear_environment")
        assert "NO UNDO" in clear.description
        assert "unload_entities" in clear.description

    def test_load_entity_prefers_showing_over_describing(self):
        load = build_agent_registry().get("load_entity")
        assert "prefer" in load.description.lower()
