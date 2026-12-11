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
        # get_model auto-detects, and the cone covers get_subtypes and
        # resolve_entities (removed in #999). Offering both costs the agent a
        # decision it cannot make well.
        for excluded in (
            "get_kind_model",
            "get_individual_model",
            "get_subtypes",
            "resolve_entities",
        ):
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
            "search_by_uid": {"uid": "1"},
            "get_entity_category": {"uid": "1"},
            "get_entity_type": {"uid": "1"},
            "get_model": {"uid": "1"},
            "get_specialization_hierarchy": {"uid": "1"},
            "get_subtypes_cone": {"uid": "1"},
            "get_all_related_facts": {"uid": "1"},
            "execute_query": {"query": "?1 > 1146 > 730044"},
            "validate_query": {"query": "?1 > 1146 > 730044"},
            "list_methods": {"uid": "1"},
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
        await registry.invoke("get_model", ToolContext(rest=rest, jwt="jwt-A"), {"uid": "1"})
        await registry.invoke("get_model", ToolContext(rest=rest, jwt="jwt-B"), {"uid": "1"})

        assert [c.args[1] for c in rest.get.call_args_list] == ["jwt-A", "jwt-B"]


@pytest.mark.asyncio
class TestEndpointMapping:
    async def test_search_text_searches_with_hybrid(self, registry, rest, ctx):
        await registry.invoke(
            "search_text",
            ctx,
            {"searchTerm": "car", "kindUID": "730044", "valuesOf": "1733", "limit": 5},
        )
        path, _jwt = rest.get.call_args.args
        assert path == "/generalSearch/hybrid"
        params = rest.get.call_args.kwargs["params"]
        assert params["query"] == "car"
        assert params["limit"] == 5
        assert params["valuesOf"] == "1733"
        # A JSON string: httpx can't send a nested object as a query parameter.
        assert json.loads(params["filter"]) == {"type": "constraint", "uid": "730044"}

    async def test_search_text_says_how_each_hit_was_found(self, registry, rest, ctx):
        # #965: `sources` (two scores) becomes one word the model can use.
        rest.get.return_value = {
            "hits": [
                {"uid": "1", "name": "automobile", "sources": {"trgm": 1, "vector": 0.62}},
                {"uid": "2", "name": "car", "sources": {"vector": 0.53}},
                {"uid": "3", "name": "automotive", "sources": {"trgm": 0.55}},
                {"uid": "4", "name": "no scores", "sources": {}},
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
            ("get_specialization_hierarchy", "/entities/specialization-hierarchy/730044"),
            ("list_methods", "/method/list/730044"),
        ]:
            rest.get.reset_mock()
            await registry.invoke(name, ctx, {"uid": "730044"})
            assert rest.get.call_args.args[0] == path

    async def test_list_methods_asks_for_a_kinds_individuals_only_when_told(
        self, registry, rest, ctx
    ):
        await registry.invoke("list_methods", ctx, {"uid": "670024"})
        assert rest.get.call_args.kwargs["params"] is None
        await registry.invoke(
            "list_methods", ctx, {"uid": "670024", "forIndividuals": True}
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
            await registry.invoke(name, ctx, {"uid": "730044"})
            assert rest.get.call_args.args[0] == path
            assert rest.get.call_args.kwargs["params"]["uid"] == "730044"

    async def test_posted_tools_send_bodies(self, registry, rest, ctx):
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

    async def test_execute_query_page_size_stays_within_bounds(self, registry, rest, ctx):
        # #999: Portal takes any pageSize, so the model could ask for 100,000.
        for asked, sent in ((100_000, 50), (0, 1), (-3, 1), (30, 30)):
            await registry.invoke(
                "execute_query", ctx, {"query": "?1 > 1146 > 730044", "pageSize": asked}
            )
            assert rest.post.call_args.kwargs["json"]["pageSize"] == sent, asked


@pytest.mark.asyncio
class TestPassthrough:
    async def test_small_answers_are_returned_unshaped(self, registry, rest, ctx):
        # get_model and the lookups are bounded on the server and carry
        # structure a projection would destroy (#999): every field stays.
        payload = {"uid": "1", "name": "car", "category": "physical object", "facts": [{"fact_uid": "1"}]}
        rest.get = AsyncMock(return_value=payload)

        for name in ("get_model", "get_entity_category", "get_entity_type", "search_by_uid"):
            assert await registry.invoke(name, ctx, {"uid": "1"}) is payload, name


def spec_row(fact_uid, sub, sup, **extra):
    """A raw 1146 row as Portal answers it, extra columns included."""
    return {
        "fact_uid": str(fact_uid),
        "lh_object_uid": str(sub),
        "lh_object_name": f"kind {sub}",
        "rel_type_uid": "1146",
        "rel_type_name": "is a specialization of",
        "rh_object_uid": str(sup),
        "rh_object_name": f"kind {sup}",
        "partial_definition": "that is a kind with a fairly long definition " * 3,
        "author": "someone@example.com",
        "collection_name": "Gellish",
        **extra,
    }


def wide_cone(root, n):
    """`n` subtypes of `root`, each with one child, in a scrambled order."""
    rows = []
    for i in range(n // 2):
        rows.append(spec_row(10_000 + i, 1_000 + i, root))
        rows.append(spec_row(20_000 + i, 5_000 + i, 1_000 + i))
    rows.reverse()
    return rows


@pytest.mark.asyncio
class TestSubtypesCone:
    """#999: the 970002 cone was 3.7 MB, four times the model's window."""

    ROOT = "970002"

    async def answer(self, registry, rest, ctx, rows, **args):
        rest.get = AsyncMock(return_value={"success": True, "cone": rows})
        return await registry.invoke("get_subtypes_cone", ctx, {"uid": self.ROOT, **args})

    async def test_rows_are_the_seven_fields(self, registry, rest, ctx):
        from src.environment.projection import FACT_FIELDS

        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 4))
        assert all(set(row) == set(FACT_FIELDS) for row in result["cone"])

    async def test_nearest_subtypes_come_first(self, registry, rest, ctx):
        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 10))
        steps = [row["rh_object_uid"] == self.ROOT for row in result["cone"]]
        assert steps == [True] * 5 + [False] * 5

    async def test_a_small_cone_comes_whole_with_its_counts(self, registry, rest, ctx):
        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 10))
        assert len(result["cone"]) == 10
        assert result["totalCount"] == 10
        assert result["subtypeCount"] == 10
        assert result["success"] is True
        assert "note" not in result and "nextOffset" not in result

    async def test_pages_join_into_the_whole_ordered_cone(self, registry, rest, ctx):
        rows = wide_cone(self.ROOT, 350)
        whole = await self.answer(registry, rest, ctx, rows, limit=300)
        everything = []
        offset = 0
        while True:
            result = await self.answer(registry, rest, ctx, rows, offset=offset)
            everything += result["cone"]
            if "nextOffset" not in result:
                break
            offset = result["nextOffset"]
        assert len(everything) == 350
        assert len({row["fact_uid"] for row in everything}) == 350
        assert everything[: len(whole["cone"])] == whole["cone"]

    async def test_a_cut_page_says_where_it_is_and_how_to_go_on(self, registry, rest, ctx):
        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 350))
        assert result["shown"] == 100
        assert result["nextOffset"] == 100
        assert "1 to 100 of 350" in result["note"]
        assert "offset=100" in result["note"]
        assert "get_subtypes_cone on one of the subtypes" in result["note"]

    async def test_the_biggest_cone_s_first_page_fits(self, registry, rest, ctx):
        from src.tools.shaping import MAX_RESULT_CHARS, size_of

        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 4_000), limit=300)
        assert size_of(result) <= MAX_RESULT_CHARS
        assert result["totalCount"] == 4_000
        assert result["nextOffset"] == result["shown"]

    async def test_an_offset_past_the_end_is_an_empty_page(self, registry, rest, ctx):
        result = await self.answer(registry, rest, ctx, wide_cone(self.ROOT, 10), offset=50)
        assert result["cone"] == []
        assert result["totalCount"] == 10

    async def test_an_answer_without_a_cone_passes_through(self, registry, rest, ctx):
        rest.get = AsyncMock(return_value={"success": True})
        assert await registry.invoke("get_subtypes_cone", ctx, {"uid": "1"}) == {"success": True}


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
                "selectedEntityId": "730044",
                "facts": [
                    {
                        "fact_uid": "2000000566",
                        "lh_object_uid": "900001",
                        "lh_object_name": "car",
                        "rel_type_uid": "1146",
                        "rel_type_name": "is a specialization of",
                        "rh_object_uid": "730044",
                        "rh_object_name": "physical object",
                        # The 29 fields that must NOT survive.
                        "author": "Marc Christophe",
                        "language_uid": "910036",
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
        assert fact["rel_type_uid"] == "1146"
        for dropped in ("author", "language_uid", "effective_from",
                        "lh_cardinalities", "successor_uid"):
            assert dropped not in fact

    @pytest.mark.asyncio
    async def test_a_nested_environment_body_is_tolerated(self):
        from src.tools.read_tools import get_environment_facts

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"facts": [{"fact_uid": "1"}]}}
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

    @staticmethod
    def environment_of(n):
        return {
            "facts": [
                {
                    "fact_uid": str(2000000000 + i),
                    "lh_object_uid": str(1000 + i),
                    "lh_object_name": f"kind of information {i}",
                    "rel_type_uid": "1146",
                    "rel_type_name": "is a specialization of",
                    "rh_object_uid": "970002",
                    "rh_object_name": "information",
                    "author": "someone@example.com",
                }
                for i in reversed(range(n))
            ]
        }

    @pytest.mark.asyncio
    async def test_a_big_environment_comes_a_page_at_a_time(self):
        # #999: after a 970002 cone load the environment holds about 4,000
        # facts, and the header tells the agent to call this tool.
        from src.tools.read_tools import get_environment_facts
        from src.tools.shaping import MAX_RESULT_CHARS, size_of

        rest = MagicMock()
        rest.get = AsyncMock(return_value=self.environment_of(4_000))
        ctx = ToolContext(rest=rest, jwt="jwt")

        first = await get_environment_facts.handler(ctx)
        assert first["totalCount"] == 4_000
        assert len(first["facts"]) == 100
        assert size_of(first) <= MAX_RESULT_CHARS
        assert first["facts"][0]["fact_uid"] == "2000000000"  # oldest first

        second = await get_environment_facts.handler(ctx, offset=first["nextOffset"])
        assert second["facts"][0]["fact_uid"] == "2000000100"


def related_row(fact_uid, rel, **extra):
    return {
        "fact_uid": str(fact_uid),
        "lh_object_uid": "700008",
        "lh_object_name": "city",
        "rel_type_uid": str(rel),
        "rel_type_name": f"relation {rel}",
        "rh_object_uid": str(9000 + fact_uid),
        "rh_object_name": f"thing {fact_uid}",
        "author": "someone@example.com",
        **extra,
    }


@pytest.mark.asyncio
class TestAllRelatedFacts:
    """#999: `city` has 442 related facts; nothing bounded the answer."""

    async def answer(self, registry, rest, ctx, rows, **args):
        rest.get = AsyncMock(return_value={"success": True, "facts": rows})
        return await registry.invoke("get_all_related_facts", ctx, {"uid": "700008", **args})

    async def test_facts_are_grouped_by_relation_then_fact(self, registry, rest, ctx):
        rows = [related_row(3, 5025), related_row(1, 1225), related_row(2, 5025), related_row(4, 1225)]
        result = await self.answer(registry, rest, ctx, rows)
        assert [(f["rel_type_uid"], f["fact_uid"]) for f in result["facts"]] == [
            ("1225", "1"), ("1225", "4"), ("5025", "2"), ("5025", "3")
        ]

    async def test_rows_keep_their_meaning_and_lose_the_bookkeeping(self, registry, rest, ctx):
        rows = [related_row(1, 5025, uom_uid="570423", uom_name="metre", partial_definition="")]
        fact = (await self.answer(registry, rest, ctx, rows))["facts"][0]
        assert fact["uom_name"] == "metre"
        assert "author" not in fact and "partial_definition" not in fact

    async def test_a_few_facts_come_whole(self, registry, rest, ctx):
        result = await self.answer(registry, rest, ctx, [related_row(i, 1225) for i in range(5)])
        assert len(result["facts"]) == 5
        assert result["totalCount"] == 5
        assert result["success"] is True
        assert "note" not in result

    async def test_many_facts_page_and_join_back_up(self, registry, rest, ctx):
        rows = [related_row(i, 1225 + i % 7) for i in range(442)]
        seen, offset = [], 0
        while True:
            result = await self.answer(registry, rest, ctx, rows, offset=offset, limit=150)
            seen += [f["fact_uid"] for f in result["facts"]]
            if "nextOffset" not in result:
                break
            offset = result["nextOffset"]
        assert sorted(seen, key=int) == [str(i) for i in range(442)]
        assert len(seen) == 442

    async def test_long_definitions_stop_a_page_early_and_say_so(self, registry, rest, ctx):
        from src.tools.shaping import MAX_RESULT_CHARS, size_of

        rows = [related_row(i, 1225, partial_definition="d" * 2_000) for i in range(100)]
        result = await self.answer(registry, rest, ctx, rows)
        assert size_of(result) <= MAX_RESULT_CHARS
        assert result["shown"] < 100
        assert result["nextOffset"] == result["shown"]


@pytest.mark.asyncio
class TestUidsAreText:
    """#36: every UID is text, digits or a `#` number; Portal refuses a number."""

    async def test_every_uid_parameter_is_text(self, registry):
        from src.tools.build import build_agent_registry
        from src.tools.registry import is_uid_schema

        for tool in build_agent_registry().all():
            for name, schema in tool.parameters["properties"].items():
                if is_uid_schema(schema) or is_uid_schema(schema.get("items")):
                    continue
                assert schema.get("type") != "integer" or name in {
                    "limit", "offset", "page", "pageSize", "start", "count", "end",
                }, f"{tool.name}.{name} is an integer"

    async def test_a_uid_sent_as_a_number_is_refused_and_says_how(self, registry, rest, ctx):
        from src.tools.registry import ToolArgumentError

        with pytest.raises(ToolArgumentError, match=r'send "730044" in quotes'):
            await registry.invoke("get_model", ctx, {"uid": 730044})
        rest.get.assert_not_awaited()

    async def test_a_list_with_a_number_is_refused(self, ctx):
        from src.tools.build import build_agent_registry
        from src.tools.registry import ToolArgumentError

        with pytest.raises(ToolArgumentError):
            await build_agent_registry().invoke("load_entities", ctx, {"uids": ["730044", 2850]})

    async def test_a_number_uid_is_encoded_in_the_path(self, registry, rest, ctx):
        for name, path in [
            ("get_model", "/model/%2334E-1"),
            ("get_specialization_hierarchy", "/entities/specialization-hierarchy/%2334E-1"),
            ("list_methods", "/method/list/%2334E-1"),
        ]:
            await registry.invoke(name, ctx, {"uid": "#34E-1"})
            assert rest.get.call_args.args[0] == path

    async def test_a_number_uid_goes_as_text_in_a_query(self, registry, rest, ctx):
        # httpx encodes a query parameter's `#` itself.
        await registry.invoke("search_by_uid", ctx, {"uid": "#34E-1"})
        assert rest.get.call_args.kwargs["params"] == {"uid": "#34E-1"}

    async def test_a_cone_with_a_number_uid_orders_it_after_digit_uids(self, registry, rest, ctx):
        rows = [spec_row("3", "#34E-1", "730000"), spec_row("2", "1000000000", "730000"), spec_row("1", "730044", "730000")]
        rest.get = AsyncMock(return_value={"success": True, "cone": rows})
        result = await registry.invoke("get_subtypes_cone", ctx, {"uid": "730000"})
        assert [r["lh_object_uid"] for r in result["cone"]] == ["730044", "1000000000", "#34E-1"]
