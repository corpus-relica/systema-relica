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

from src.services.definition_generator import DefinitionGenerator

pytestmark = pytest.mark.asyncio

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


class TestHierarchyRead:
    async def test_reads_through_the_tool_layer(self):
        gen = generator(HIERARCHY)

        result = await gen._get_specialization_hierarchy(730044, "jwt-abc")

        assert result == HIERARCHY
        name, ctx, args = gen.tools.invoke.call_args.args
        assert name == "get_specialization_hierarchy"
        assert args == {"uid": 730044}

    async def test_carries_the_callers_credential(self):
        # Without it the read is unscoped and comes back empty under
        # default-deny — the definition would then be built on nothing.
        gen = generator(HIERARCHY)

        await gen._get_specialization_hierarchy(730044, "jwt-abc")

        _name, ctx, _args = gen.tools.invoke.call_args.args
        assert ctx.jwt == "jwt-abc"

    async def test_does_not_import_the_legacy_client(self):
        import src.services.definition_generator as module

        source = open(module.__file__).read()
        assert "clients.archivist" not in source
        assert "archivist_client" not in source


class TestNoInventedHierarchy:
    async def test_a_failed_read_returns_nothing_not_fiction(self):
        # The old fallback returned made-up facts ("physical object : thing"),
        # so a broken read produced a plausible definition anchored to a
        # taxonomy that does not exist.
        gen = generator(raises=Exception("Portal unreachable"))

        result = await gen._get_specialization_hierarchy(730044, "jwt")

        assert result == {"facts": []}

    async def test_an_empty_read_stays_empty(self):
        gen = generator({"facts": []})
        assert await gen._get_specialization_hierarchy(730044, "jwt") == {"facts": []}

    async def test_empty_hierarchy_yields_no_context(self):
        gen = generator({"facts": []})
        assert gen._build_hierarchy_context({"facts": []}) == (
            "No hierarchy context available."
        )


class TestEndToEnd:
    async def test_without_an_llm_it_degrades_honestly(self):
        gen = generator(HIERARCHY)

        definition = await gen.generate_definition(730044, "hot hatch", "jwt")

        # No OpenAI client configured, so the documented fallback stands in —
        # what matters is that it does not raise and does not invent ontology.
        assert "hot hatch" in definition

    async def test_the_hierarchy_becomes_prompt_context(self):
        gen = generator(HIERARCHY)

        context = gen._build_hierarchy_context(HIERARCHY)

        assert "hatchback : is a specialization of : car" in context
        assert "a car with a rear door that opens upward" in context
