"""The curated read tool layer (#988).

Two things worth pinning beyond "each tool calls its endpoint":

  * The layer is READ-ONLY. `test_no_write_tools` fails the moment someone adds
    a write or a method invocation, which is the boundary #982 draws.
  * The credential rides the CALL, not the registry. Two users' turns overlap;
    a credential cached anywhere longer-lived would let one user's scope answer
    another user's question.
"""

import json

import pytest
from unittest.mock import AsyncMock, MagicMock

from src.tools import build_registry, ToolContext
from src.tools.read_tools import READ_TOOLS

EXPECTED = {
    "search_text",
    "search_by_uid",
    "resolve_entities",
    "get_entity_category",
    "get_entity_type",
    "get_model",
    "get_specialization_hierarchy",
    "get_subtypes_cone",
    "get_all_related_facts",
    "execute_query",
    "validate_query",
    "list_methods",
    # Added in #989: bulk environment facts by tool, so the always-on header
    # can stay small while the agent can still ask what is on screen.
    "get_environment_facts",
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


@pytest.fixture
def registry():
    return build_registry()


class TestRegistry:
    def test_exactly_the_curated_set(self, registry):
        # An exact set, not a count: the point is that the roster is a
        # deliberate list someone reviewed, so anything appearing without a
        # matching entry here fails.
        assert set(registry.names()) == EXPECTED

    def test_no_write_tools(self, registry):
        # #982 is strictly read-only: no writes, no method invocation, not even
        # dry-run. This is the guard on that boundary.
        #
        # Matched per name TOKEN, not as substrings — "get_all_related_facts"
        # contains "relate" and is a read.
        write_verbs = {
            "submit", "delete", "relate", "unrelate", "persist", "invoke",
            "create", "update", "patch", "remove", "add", "set", "write",
            "destroy", "scaffold", "preview",
        }
        for name in registry.names():
            offending = write_verbs & set(name.split("_"))
            assert not offending, f"{name} looks like a write: {offending}"

    def test_near_duplicates_are_absent(self, registry):
        # get_model auto-detects, and the cone covers get_subtypes. Offering
        # both costs the agent a decision it cannot make well.
        for excluded in ("get_kind_model", "get_individual_model", "get_subtypes"):
            assert excluded not in registry.names()

    def test_schemas_are_well_formed(self, registry):
        for schema in registry.schemas():
            assert schema["name"]
            assert len(schema["description"]) > 40, schema["name"]
            params = schema["parameters"]
            assert params["type"] == "object"
            for name in params["required"]:
                assert name in params["properties"], f"{schema['name']}.{name}"

    def test_every_property_is_described(self, registry):
        for schema in registry.schemas():
            for prop, spec in schema["parameters"]["properties"].items():
                assert spec.get("description"), f"{schema['name']}.{prop}"

    def test_duplicate_registration_is_rejected(self, registry):
        with pytest.raises(ValueError):
            registry.register(READ_TOOLS[0])

    def test_unknown_tool_names_the_alternatives(self, registry):
        with pytest.raises(KeyError, match="search_text"):
            registry.get("nonexistent_tool")


@pytest.mark.asyncio
class TestCredentialHandling:
    async def test_every_tool_passes_the_callers_credential(self, registry, rest, ctx):
        # A tool that forgot the jwt would read as some other identity — or,
        # under default-deny, read nothing and report an empty graph.
        minimal = {
            "search_text": {"searchTerm": "car"},
            "search_by_uid": {"uid": 1},
            "resolve_entities": {"uids": [1]},
            "get_entity_category": {"uid": 1},
            "get_entity_type": {"uid": 1},
            "get_model": {"uid": 1},
            "get_specialization_hierarchy": {"uid": 1},
            "get_subtypes_cone": {"uid": 1},
            "get_all_related_facts": {"uid": 1},
            "execute_query": {"query": "?1 > 1146 > 730044"},
            "validate_query": {"query": "?1 > 1146 > 730044"},
            "list_methods": {"uid": 1},
            "get_environment_facts": {},  # the caller's identity IS the argument
        }
        assert set(minimal) == EXPECTED  # keeps this list honest as tools change

        for name, args in minimal.items():
            rest.get.reset_mock()
            rest.post.reset_mock()

            await registry.invoke(name, ctx, args)

            call = rest.get.call_args or rest.post.call_args
            assert call is not None, name
            # jwt is the second positional arg on both verbs.
            assert call.args[1] == "jwt-abc", name

    async def test_two_contexts_do_not_share_a_credential(self, registry, rest):
        await registry.invoke("get_model", ToolContext(rest=rest, jwt="jwt-A"), {"uid": 1})
        await registry.invoke("get_model", ToolContext(rest=rest, jwt="jwt-B"), {"uid": 1})

        assert [c.args[1] for c in rest.get.call_args_list] == ["jwt-A", "jwt-B"]


@pytest.mark.asyncio
class TestEndpointMapping:
    async def test_search_text_searches_with_hybrid(self, registry, rest, ctx):
        await registry.invoke(
            "search_text",
            ctx,
            {"searchTerm": "car", "kindUID": 730044, "valuesOf": 1733, "limit": 5},
        )
        path, _jwt = rest.get.call_args.args
        assert path == "/generalSearch/hybrid"
        params = rest.get.call_args.kwargs["params"]
        assert params["query"] == "car"
        assert params["limit"] == 5
        assert params["valuesOf"] == 1733
        # A JSON string: httpx can't send a nested object as a query parameter.
        assert json.loads(params["filter"]) == {"type": "constraint", "uid": 730044}

    async def test_search_text_says_how_each_hit_was_found(self, registry, rest, ctx):
        # #965: `sources` (two scores) becomes one word the model can use.
        rest.get.return_value = {
            "hits": [
                {"uid": 1, "name": "automobile", "sources": {"trgm": 1, "vector": 0.62}},
                {"uid": 2, "name": "car", "sources": {"vector": 0.53}},
                {"uid": 3, "name": "automotive", "sources": {"trgm": 0.55}},
                {"uid": 4, "name": "no scores", "sources": {}},
            ],
            "retrieval": {"vectors": "used"},
        }

        answer = await registry.invoke("search_text", ctx, {"searchTerm": "automobile"})

        assert [hit.get("found") for hit in answer["hits"]] == [
            "both",
            "meaning",
            "name",
            None,
        ]
        assert all("sources" not in hit for hit in answer["hits"])
        assert answer["retrieval"] == {"vectors": "used"}

    async def test_search_text_passes_an_answer_without_hits_through(
        self, registry, rest, ctx
    ):
        rest.get.return_value = {"error": "x"}
        assert await registry.invoke("search_text", ctx, {"searchTerm": "car"}) == {
            "error": "x"
        }

    async def test_search_text_defaults_to_ten_hits_and_no_filter(
        self, registry, rest, ctx
    ):
        await registry.invoke("search_text", ctx, {"searchTerm": "car"})
        params = rest.get.call_args.kwargs["params"]
        assert params["limit"] == 10
        assert params["filter"] is None
        assert params["valuesOf"] is None

    @pytest.mark.parametrize("asked, sent", [(100, 25), (25, 25), (0, 1), (-3, 1)])
    async def test_search_text_caps_the_hit_count(
        self, registry, rest, ctx, asked, sent
    ):
        await registry.invoke(
            "search_text", ctx, {"searchTerm": "car", "limit": asked}
        )
        assert rest.get.call_args.kwargs["params"]["limit"] == sent

    async def test_uid_bearing_paths_interpolate(self, registry, rest, ctx):
        for name, path in [
            ("get_model", "/model/730044"),
            ("get_specialization_hierarchy", "/concept/specialization-hierarchy/730044"),
            ("list_methods", "/method/list/730044"),
        ]:
            rest.get.reset_mock()
            await registry.invoke(name, ctx, {"uid": 730044})
            assert rest.get.call_args.args[0] == path

    async def test_list_methods_asks_for_a_kinds_individuals_only_when_told(
        self, registry, rest, ctx
    ):
        await registry.invoke("list_methods", ctx, {"uid": 670024})
        assert rest.get.call_args.kwargs["params"] is None
        await registry.invoke(
            "list_methods", ctx, {"uid": 670024, "forIndividuals": True}
        )
        assert rest.get.call_args.kwargs["params"] == {"forIndividuals": "true"}

    async def test_uid_bearing_queries_use_params(self, registry, rest, ctx):
        for name, path in [
            ("get_entity_category", "/retrieveEntity/category"),
            ("get_entity_type", "/retrieveEntity/type"),
            ("get_subtypes_cone", "/fact/subtypes-cone"),
            ("get_all_related_facts", "/fact/all-related"),
            ("search_by_uid", "/generalSearch/uid"),
        ]:
            rest.get.reset_mock()
            await registry.invoke(name, ctx, {"uid": 730044})
            assert rest.get.call_args.args[0] == path
            assert rest.get.call_args.kwargs["params"]["uid"] == 730044

    async def test_posted_tools_send_bodies(self, registry, rest, ctx):
        await registry.invoke("resolve_entities", ctx, {"uids": [1, 2]})
        assert rest.post.call_args.args[0] == "/concept/entities"
        assert rest.post.call_args.kwargs["json"] == {"uids": [1, 2]}

        rest.post.reset_mock()
        await registry.invoke("validate_query", ctx, {"query": "?1 > 1146 > 730044"})
        assert rest.post.call_args.args[0] == "/query/validate"
        assert rest.post.call_args.kwargs["json"] == {"query": "?1 > 1146 > 730044"}

    async def test_execute_query_omits_absent_pagination(self, registry, rest, ctx):
        await registry.invoke("execute_query", ctx, {"query": "?1 > 1146 > 730044"})
        assert rest.post.call_args.kwargs["json"] == {"query": "?1 > 1146 > 730044"}

    async def test_execute_query_includes_pagination_when_given(self, registry, rest, ctx):
        await registry.invoke(
            "execute_query", ctx, {"query": "?1 > 1146 > 730044", "page": 2, "pageSize": 50}
        )
        body = rest.post.call_args.kwargs["json"]
        assert body["page"] == 2 and body["pageSize"] == 50


@pytest.mark.asyncio
class TestPassthrough:
    async def test_portal_json_is_returned_unshaped(self, registry, rest, ctx):
        # Shaping depends on the agent's context budget, which #989 defines.
        payload = {"success": True, "facts": [{"fact_uid": 1}, {"fact_uid": 2}]}
        rest.get = AsyncMock(return_value=payload)

        assert await registry.invoke("get_all_related_facts", ctx, {"uid": 1}) is payload


class TestEnvironmentFactsTool:
    """The bulk-environment tool (#989).

    Deliberately shaped rather than passed through. #988 chose raw passthrough
    for the read tools and left shaping to #989 — this is where that bill comes
    due: the route answers 36 fields per fact at roughly 1.3 KB each, so a few
    hundred loaded facts would spend hundreds of KB of context on provenance
    and bitemporality columns nobody asked about.
    """

    @pytest.mark.asyncio
    async def test_facts_are_projected_to_the_readable_triple(self):
        from src.tools.read_tools import get_environment_facts

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={
                "id": 12,
                "selectedEntityId": 730044,
                "facts": [
                    {
                        "fact_uid": 2000000566,
                        "lh_object_uid": 900001,
                        "lh_object_name": "car",
                        "rel_type_uid": 1146,
                        "rel_type_name": "is a specialization of",
                        "rh_object_uid": 730044,
                        "rh_object_name": "physical object",
                        # The 29 fields that must NOT survive.
                        "author": "Marc Christophe",
                        "language_uid": 910036,
                        "effective_from": "2026-07-02T04:08:55.292Z",
                        "lh_cardinalities": None,
                        "successor_uid": None,
                    }
                ],
            }
        )

        result = await get_environment_facts.handler(
            ToolContext(rest=rest, jwt="jwt")
        )

        assert result["totalCount"] == 1
        fact = result["facts"][0]
        assert fact["lh_object_name"] == "car"
        assert fact["rel_type_uid"] == 1146
        for dropped in ("author", "language_uid", "effective_from",
                        "lh_cardinalities", "successor_uid"):
            assert dropped not in fact

    @pytest.mark.asyncio
    async def test_a_nested_environment_body_is_tolerated(self):
        from src.tools.read_tools import get_environment_facts

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"facts": [{"fact_uid": 1}]}}
        )

        result = await get_environment_facts.handler(
            ToolContext(rest=rest, jwt="jwt")
        )

        assert result["totalCount"] == 1

    @pytest.mark.asyncio
    async def test_an_empty_environment_is_not_an_error(self):
        from src.tools.read_tools import get_environment_facts

        rest = MagicMock()
        rest.get = AsyncMock(return_value={"facts": []})

        result = await get_environment_facts.handler(
            ToolContext(rest=rest, jwt="jwt")
        )

        assert result == {"facts": [], "totalCount": 0}
