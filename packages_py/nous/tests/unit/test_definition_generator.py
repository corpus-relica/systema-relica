"""Definition generation, ported onto the Portal transport (#988).

`conjure-definition` is the ✨ button in six Modelling forms — a live feature.
It read the graph through a direct, unauthenticated Archivist socket, which
ADR-026 removes, so this is the port rather than a rewrite: same prompt, same
output, different way of getting the hierarchy.

The other thing pinned here is the removal of the invented-hierarchy fallback.
It used to hand the model a fictional taxonomy when the read failed, producing
a confident definition grounded in nothing.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock

from src.server.socketio_server import NOUSSocketIOServer
from src.services.definition_generator import (
    DefinitionGenerator,
    supertype_name_of,
    to_clause,
    with_new_supertype,
)


HIERARCHY = {
    "facts": [
        {
            "lh_object_name": "hatchback",
            "rh_object_name": "car",
            "partial_definition": "a car with a rear door that opens upward",
        },
        {
            "lh_object_name": "car",
            "rh_object_name": "vehicle",
            "partial_definition": "a vehicle for carrying passengers",
        },
    ]
}


def generator(hierarchy_result=None, raises=None):
    rest = MagicMock()
    gen = DefinitionGenerator(rest=rest)
    gen.openai_client = None  # keep the LLM out of it
    gen.tools = MagicMock()
    gen.tools.invoke = AsyncMock(
        side_effect=raises, return_value=hierarchy_result
    )
    return gen


@pytest.mark.asyncio
class TestHierarchyRead:
    async def test_reads_through_the_tool_layer(self):
        gen = generator(HIERARCHY)

        result = await gen._get_specialization_hierarchy("730044", "jwt-abc")

        assert result == HIERARCHY
        name, ctx, args = gen.tools.invoke.call_args.args
        assert name == "get_specialization_hierarchy"
        assert args == {"uid": "730044"}

    async def test_carries_the_callers_credential(self):
        # Without it the read is unscoped and comes back empty under
        # default-deny — the definition would then be built on nothing.
        gen = generator(HIERARCHY)

        await gen._get_specialization_hierarchy("730044", "jwt-abc")

        _name, ctx, _args = gen.tools.invoke.call_args.args
        assert ctx.jwt == "jwt-abc"

    async def test_does_not_import_the_legacy_client(self):
        import src.services.definition_generator as module

        source = open(module.__file__).read()
        assert "clients.archivist" not in source
        assert "archivist_client" not in source


@pytest.mark.asyncio
class TestNoInventedHierarchy:
    async def test_a_failed_read_returns_nothing_not_fiction(self):
        # The old fallback returned made-up facts ("physical object : thing"),
        # so a broken read produced a plausible definition anchored to a
        # taxonomy that does not exist.
        gen = generator(raises=Exception("Portal unreachable"))

        result = await gen._get_specialization_hierarchy("730044", "jwt")

        assert result == {"facts": []}

    async def test_an_empty_read_stays_empty(self):
        gen = generator({"facts": []})
        assert await gen._get_specialization_hierarchy("730044", "jwt") == {"facts": []}

    async def test_empty_hierarchy_yields_no_context(self):
        gen = generator({"facts": []})
        assert gen._build_hierarchy_context({"facts": []}) == (
            "No hierarchy context available."
        )


@pytest.mark.asyncio
class TestEndToEnd:
    async def test_without_an_llm_it_suggests_nothing(self):
        gen = generator(HIERARCHY)

        definition = await gen.generate_definition("730044", "hot hatch", "jwt")

        # No OpenAI client configured: no suggestion, rather than boilerplate
        # the form would insert as a definition (#1110). It does not raise.
        assert definition == ""

    async def test_the_hierarchy_becomes_prompt_context(self):
        gen = generator(HIERARCHY)

        context = gen._build_hierarchy_context(HIERARCHY)

        assert "hatchback : is a specialization of : car" in context
        assert "a car with a rear door that opens upward" in context


class TestTheClause:
    """#1110: the form stores the clause ("that ..."); it writes "is a <supertype>"
    itself, so the suggestion must be the clause alone."""

    def test_drops_an_echoed_prompt_line_and_its_supertype(self):
        # What gpt-4o-mini answered live for "red car" under car: the whole
        # prompt line, with the wrong supertype.
        echoed = (
            "red car : is a specialization of : vehicle :: is a vehicle that is "
            "painted in the color red."
        )
        assert to_clause(echoed) == "that is painted in the color red."

    def test_keeps_a_clause_as_it_is(self):
        assert to_clause("that is intended for fighting fires") == (
            "that is intended for fighting fires"
        )
        assert to_clause("of which its colour is red") == "of which its colour is red"

    def test_completes_a_continuation_after_that(self):
        assert to_clause("is painted red") == "that is painted red"

    def test_turns_which_into_that(self):
        assert to_clause("is a car which is painted red") == "that is painted red"

    def test_strips_quotes_and_an_article_led_restatement(self):
        assert to_clause('"an intrinsic aspect that is the colour of a car"') == (
            "that is the colour of a car"
        )

    def test_empty_stays_empty(self):
        assert to_clause("  ") == ""


class TestTheSupertypeName:
    def test_is_found_by_uid_not_position(self):
        hierarchy = {
            "facts": [
                {"lh_object_uid": "670122", "lh_object_name": "vehicle"},
                {"lh_object_uid": "670024", "lh_object_name": "car"},
            ]
        }
        assert supertype_name_of(hierarchy, "670024") == "car"

    def test_falls_back_to_the_first_fact_then_anything(self):
        assert supertype_name_of(HIERARCHY, "730044") == "hatchback"
        assert supertype_name_of({"facts": []}, "730044") == "anything"


QUALITY_HIERARCHY = {
    "facts": [
        {
            "lh_object_uid": "551008",
            "lh_object_name": "quality",
            "rh_object_name": "characteristic",
            "partial_definition": "that can be qualified",
        },
    ]
}

RIPENESS = {
    "name": "ripeness",
    "definition": "that indicates how far a fruit has developed",
}


class TestANewSupertype:
    """#1111: a value of an aspect kind the form is still defining. The
    aspect isn't in the DB, so the form sends its name and definition, and
    the hierarchy is read for the supertype it sits under."""

    def test_its_line_goes_above_the_hierarchy(self):
        context = with_new_supertype(
            "quality : is a specialization of : characteristic :: x",
            RIPENESS,
            "quality",
        )

        assert context.splitlines() == [
            "ripeness : is a specialization of : quality :: "
            "that indicates how far a fruit has developed",
            "quality : is a specialization of : characteristic :: x",
        ]

    def test_without_a_definition_or_a_hierarchy(self):
        context = with_new_supertype(
            "No hierarchy context available.",
            {"name": "ripeness", "definition": " "},
            "quality",
        )

        assert context == (
            "ripeness : is a specialization of : quality :: "
            "no definition available"
        )

    @pytest.mark.asyncio
    async def test_the_suggestion_is_asked_under_it(self):
        gen = generator(QUALITY_HIERARCHY)
        gen.openai_client = MagicMock()
        gen._generate_with_openai = AsyncMock(
            return_value="that is not yet ready to eat"
        )

        clause = await gen.generate_definition("551008", "unripe", "jwt", RIPENESS)

        assert clause == "that is not yet ready to eat"
        gen.tools.invoke.assert_awaited_once()
        context, name, supertype = gen._generate_with_openai.await_args.args
        assert name == "unripe"
        assert supertype == "ripeness"
        assert context.splitlines()[0].startswith(
            "ripeness : is a specialization of : quality ::"
        )

    @pytest.mark.asyncio
    async def test_without_one_the_picked_supertype_is_used(self):
        gen = generator(QUALITY_HIERARCHY)
        gen.openai_client = MagicMock()
        gen._generate_with_openai = AsyncMock(return_value="that is sweet")

        await gen.generate_definition("551008", "sweetness", "jwt")

        assert gen._generate_with_openai.await_args.args[2] == "quality"

    @pytest.mark.asyncio
    async def test_the_server_passes_it_on(self):
        server = NOUSSocketIOServer()
        generate = AsyncMock(return_value="that is not yet ready to eat")
        server.set_definition_generator(generate)

        result = await server.handle_conjure_definition(
            {
                "supertypeUID": "551008",
                "newKindName": "unripe",
                "newSupertype": RIPENESS,
                "auth": {"jwt": "header.payload.signature"},
            },
            "sid-1",
        )

        generate.assert_awaited_once_with(
            "551008", "unripe", "header.payload.signature", RIPENESS
        )
        assert result["definition"] == "that is not yet ready to eat"
