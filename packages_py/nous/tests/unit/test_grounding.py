"""Deriving corpus-specific values from the live graph (#989).

Two things carry weight here. The method-definition kind is matched **exactly**
rather than by name, because search is fuzzy and a near-miss would point the
agent's whole method vocabulary at the wrong kind. And every failure degrades
rather than raising: refusing to answer a user because a prompt decoration
could not be resolved trades a small inaccuracy for a total outage.
"""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock

from src.agent.grounding import (
    METHOD_DEF_KIND_NAME,
    METHOD_KIND_UID,
    QUINTESSENTIAL_ROOTS,
    GraphGrounding,
    GroundingResolver,
    _facts_of,
    _hits_of,
)

# Marked per async class rather than module-wide: `pytest.ini` is inert (it
# uses the setup.cfg `[tool:pytest]` header), so asyncio_mode stays STRICT and
# a blanket mark lands on the sync tests too, which pytest warns about.


# The shapes below are copied from the dev platform, not invented: `search_text`
# answers search:hybrid's {hits: [...]} (#1208), and `search_by_uid` answers
# {entity: {facts: [...]}}.
def method_def_hit(**changes):
    hit = {
        "uid": "1000000176",
        "name": METHOD_DEF_KIND_NAME,
        "matchedName": METHOD_DEF_KIND_NAME,
        "matchedVia": "1146",
        "nature": "kind",
        "category": "information",
        "definition": (
            "A method definition specific to the Relica platform DSL and "
            "interpreter"
        ),
        "parents": [{"uid": METHOD_KIND_UID, "name": "method", "via": "1146"}],
        "score": 1,
        "sources": {"trgm": 1},
    }
    hit.update(changes)
    return hit


METHOD_DEF_HIT = {"hits": [method_def_hit()]}


def entity_named(uid, name):
    return {
        "success": True,
        "entity": {
            "facts": [
                {
                    "fact_uid": "1001541",
                    "lh_object_uid": uid,
                    "lh_object_name": name,
                    "rel_type_uid": "1146",
                    "rh_object_uid": "1394",
                    "rh_object_name": "whole individual thing",
                }
            ]
        },
    }


def registry_for(search_text=METHOD_DEF_HIT, names=None):
    """A registry double answering the two tools grounding uses."""
    names = names if names is not None else dict(QUINTESSENTIAL_ROOTS)

    async def invoke(name, ctx, args=None):
        args = args or {}
        if name == "search_text":
            if isinstance(search_text, Exception):
                raise search_text
            return search_text
        if name == "search_by_uid":
            uid = args["uid"]
            if isinstance(names, Exception):
                raise names
            if uid not in names:
                return {"success": True, "entity": {"facts": []}}
            return entity_named(uid, names[uid])
        raise KeyError(name)

    registry = MagicMock()
    registry.invoke = AsyncMock(side_effect=invoke)
    return registry


@pytest.mark.asyncio
class TestMethodDefinitionKind:
    async def test_resolved_from_the_graph(self):
        grounding = await GroundingResolver().get(registry_for(), MagicMock())
        assert grounding.method_definition_kind_uid == "1000000176"

    async def test_a_name_match_alone_is_not_enough(self):
        # Fuzzy search will happily return something merely similar. Matching
        # only the name would aim the agent's method vocabulary at whatever
        # came back first.
        wrong_parent = {
            "hits": [
                method_def_hit(
                    uid="999",
                    parents=[{"uid": "123456", "name": "other", "via": "1146"}],
                )
            ]
        }
        grounding = await GroundingResolver().get(
            registry_for(search_text=wrong_parent), MagicMock()
        )
        assert grounding.method_definition_kind_uid is None

    async def test_a_near_miss_name_is_refused(self):
        # search:hybrid tolerates typos (#1208), so a similar name can rank
        # first; only the exact name counts.
        near_miss = {
            "hits": [
                method_def_hit(uid="999", name="Relica method definitions"),
                method_def_hit(),
            ]
        }
        grounding = await GroundingResolver().get(
            registry_for(search_text=near_miss), MagicMock()
        )
        assert grounding.method_definition_kind_uid == "1000000176"

    async def test_an_individual_is_not_the_kind(self):
        classified = {
            "hits": [
                method_def_hit(
                    uid="999",
                    nature="individual",
                    # classification, not specialization
                    parents=[
                        {"uid": METHOD_KIND_UID, "name": "method", "via": "1225"}
                    ],
                )
            ]
        }
        grounding = await GroundingResolver().get(
            registry_for(search_text=classified), MagicMock()
        )
        assert grounding.method_definition_kind_uid is None

    async def test_fact_rows_are_not_hits(self):
        # The old search:general answer: nothing in it is a hit any more.
        fact_rows = {
            "facts": [
                {
                    "lh_object_uid": "1000000176",
                    "lh_object_name": METHOD_DEF_KIND_NAME,
                    "rel_type_uid": "1146",
                    "rh_object_uid": METHOD_KIND_UID,
                }
            ]
        }
        grounding = await GroundingResolver().get(
            registry_for(search_text=fact_rows), MagicMock()
        )
        assert grounding.method_definition_kind_uid is None

    async def test_a_failed_lookup_is_recorded_not_raised(self):
        grounding = await GroundingResolver().get(
            registry_for(search_text=RuntimeError("Portal down")), MagicMock()
        )
        assert grounding.method_definition_kind_uid is None
        assert any("method-definition" in d for d in grounding.discrepancies)


@pytest.mark.asyncio
class TestRootNames:
    async def test_every_root_is_named_from_the_graph(self):
        grounding = await GroundingResolver().get(registry_for(), MagicMock())
        assert grounding.root_names == QUINTESSENTIAL_ROOTS

    async def test_matching_names_produce_no_correction(self):
        grounding = await GroundingResolver().get(registry_for(), MagicMock())
        assert grounding.discrepancies == []
        assert "Corrections" not in grounding.render()

    async def test_a_renamed_root_is_corrected_in_the_prompt(self):
        # The point of reading them back: a prompt that asserts 730044 is
        # "physical object" when the graph disagrees teaches the model
        # something false.
        renamed = dict(QUINTESSENTIAL_ROOTS)
        renamed["730044"] = "physical thing"

        grounding = await GroundingResolver().get(
            registry_for(names=renamed), MagicMock()
        )

        assert any("730044" in d for d in grounding.discrepancies)
        assert "physical thing" in grounding.render()

    async def test_an_unresolvable_root_is_flagged_loudly(self):
        # Louder than a rename: either the corpus is not seeded as expected, or
        # this user cannot see the ontology library at all.
        missing = {uid: n for uid, n in QUINTESSENTIAL_ROOTS.items() if uid != "970002"}

        grounding = await GroundingResolver().get(
            registry_for(names=missing), MagicMock()
        )

        assert any("970002" in d and "did not resolve" in d
                   for d in grounding.discrepancies)

    async def test_information_is_among_the_roots(self):
        # 970002 has been its own category since #866; the config table this
        # replaced never listed it.
        assert QUINTESSENTIAL_ROOTS["970002"] == "information"


@pytest.mark.asyncio
class TestCaching:
    async def test_resolved_once_and_reused(self):
        resolver = GroundingResolver()
        registry = registry_for()

        first = await resolver.get(registry, MagicMock())
        calls_after_first = registry.invoke.await_count
        second = await resolver.get(registry, MagicMock())

        assert first is second
        assert registry.invoke.await_count == calls_after_first

    async def test_concurrent_first_turns_resolve_once(self):
        # Several users' first turns can land together; paying for the lookup
        # once is the entire point of caching it.
        resolver = GroundingResolver()
        registry = registry_for()

        results = await asyncio.gather(
            *[resolver.get(registry, MagicMock()) for _ in range(5)]
        )

        assert all(r is results[0] for r in results)
        # 1 search_text + one search_by_uid per root, not five times over.
        assert registry.invoke.await_count == 1 + len(QUINTESSENTIAL_ROOTS)

    async def test_nothing_is_resolved_before_the_first_credentialed_turn(self):
        # ADR-026: NOUS holds no credential of its own, so there is nothing to
        # read with at import or boot time.
        assert not GroundingResolver().resolved


class TestRender:
    def test_empty_grounding_renders_nothing(self):
        # Better a prompt with no corpus section than one asserting blanks.
        assert GraphGrounding().render() == ""

    def test_the_method_kind_uid_is_marked_corpus_specific(self):
        rendered = GraphGrounding(method_definition_kind_uid="1000000176").render()
        assert "1000000176" in rendered
        assert "corpus currently loaded" in rendered


class TestHitExtraction:
    def test_search_text_shape(self):
        assert _hits_of({"hits": [{"a": 1}, "x"]}) == [{"a": 1}]

    def test_nothing_usable(self):
        for value in (None, {}, {"hits": None}, {"facts": [{"a": 1}]}, [{"a": 1}]):
            assert _hits_of(value) == []


class TestFactExtraction:
    def test_facts_shape(self):
        assert _facts_of({"facts": [{"a": 1}]}) == [{"a": 1}]

    def test_search_by_uid_shape(self):
        # Nested one level deeper — the asymmetry that motivates this helper.
        assert _facts_of({"entity": {"facts": [{"a": 1}]}}) == [{"a": 1}]

    def test_bare_list(self):
        assert _facts_of([{"a": 1}]) == [{"a": 1}]

    def test_nothing_usable(self):
        for value in (None, {}, {"facts": None}, "text", 7):
            assert _facts_of(value) == []
