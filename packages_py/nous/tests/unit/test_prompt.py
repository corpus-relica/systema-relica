"""The system prompt (#989).

A prompt is not unit-testable for whether it *works* — that is what the golden
questions are for. What is testable is that the load-bearing instructions are
actually present, in the right place, and have not been quietly edited away by
a later refactor. The UID rule is the one that matters most: without it a
hallucinated integer returns real facts about the wrong entity and nothing
flags it.
"""

import re

from src.agent.prompt import (
    ANSWERING,
    ENVIRONMENT_DOCTRINE,
    OPERATIONAL_DOCTRINE,
    PLATFORM_DELTA,
    SEMANTIC_GROUNDING,
    build_system_prompt,
)


def says(text: str, phrase: str) -> bool:
    """Whether `text` contains `phrase`, ignoring how the prose is wrapped.

    Asserting raw substrings against hand-wrapped prose fails the moment a
    phrase straddles a line break — which makes the test track the line
    wrapping rather than the instruction, and invites editing the prompt to
    suit the test.
    """
    collapse = lambda s: re.sub(r"\s+", " ", s)
    return collapse(phrase).lower() in collapse(text).lower()


class TestTheUIDRule:
    def test_it_is_stated(self):
        assert says(OPERATIONAL_DOCTRINE, "Never fabricate a UID")
        assert says(OPERATIONAL_DOCTRINE, "never invent")

    def test_it_explains_why_rather_than_only_forbidding(self):
        # "Don't do X" without the consequence is the kind of rule a model
        # trades away under pressure. The reason it cannot self-correct — the
        # graph answers a wrong UID with real facts and no error — is what
        # makes the rule stick.
        assert says(OPERATIONAL_DOCTRINE, "will not stop you")
        assert says(OPERATIONAL_DOCTRINE, "wrong one")

    def test_it_comes_before_the_other_operational_rules(self):
        # First, deliberately: everything after it is about which tool to
        # reach for, and none of that matters if the UID is invented.
        assert OPERATIONAL_DOCTRINE.index("Never fabricate a UID") < (
            OPERATIONAL_DOCTRINE.index("Resolve names to UIDs")
        )


class TestSemanticGrounding:
    def test_the_spine_relations_are_named_with_their_uids(self):
        assert "1146" in SEMANTIC_GROUNDING
        assert "1225" in SEMANTIC_GROUNDING
        assert "730000" in SEMANTIC_GROUNDING

    def test_kind_individual_bifurcation_is_present(self):
        assert "KIND" in SEMANTIC_GROUNDING
        assert "INDIVIDUAL" in SEMANTIC_GROUNDING
        assert says(SEMANTIC_GROUNDING, "disjoint")

    def test_all_seven_categories_with_their_roots(self):
        for uid in ("730044", "790229", "193671", "160170", "2850", "790123", "970002"):
            assert uid in SEMANTIC_GROUNDING, f"category root {uid} missing"

    def test_it_says_the_roots_nest(self):
        # They are not a flat partition — role and information both sit under
        # aspect, occurrence under state. A model told otherwise will
        # confidently mis-categorize.
        assert says(SEMANTIC_GROUNDING, "nest")

    def test_the_set_theoretic_treatise_is_gone(self):
        # Deliberately dropped from the legacy prompt: correct, and unlikely
        # to affect tool-use discipline, which is what actually fails.
        for artefact in ("K × K", "⟺", "Antisymmetric", "∀k ∈ K"):
            assert artefact not in SEMANTIC_GROUNDING


class TestOperationalDoctrine:
    def test_empty_is_distinguished_from_failure(self):
        # The distinction the tool bridge exists to preserve: under
        # default-deny a forbidden read returns nothing rather than failing.
        assert "TOOL_ERROR" in OPERATIONAL_DOCTRINE
        assert says(OPERATIONAL_DOCTRINE, "Empty is not the same as broken")

    def test_collection_scoping_is_explained_as_an_epistemic_limit(self):
        # Not just "scoping exists" — that missing and out-of-scope are
        # indistinguishable from the agent's position, so it should hedge.
        assert says(OPERATIONAL_DOCTRINE, "collection scope")
        assert says(OPERATIONAL_DOCTRINE, "I do not see any")

    def test_the_graph_is_read_only(self):
        # Narrowed by #995: the agent CAN change the environment now, so the
        # prompt no longer says "read only" flatly. What must still be stated
        # is that the GRAPH cannot be changed — and, because the two are easy
        # to conflate, that the environment is a different thing.
        assert says(OPERATIONAL_DOCTRINE, "cannot change the graph")
        assert says(OPERATIONAL_DOCTRINE, "dry run")
        assert says(OPERATIONAL_DOCTRINE, "is a different thing entirely")

    def test_cone_is_preferred_to_repeated_walks(self):
        assert "get_subtypes_cone" in OPERATIONAL_DOCTRINE
        assert says(OPERATIONAL_DOCTRINE, "level by level")

    def test_the_cone_is_paged_and_can_be_narrowed(self):
        # #999: the cone comes a page at a time, nearest kinds first.
        assert says(OPERATIONAL_DOCTRINE, "nearest kinds first")
        assert "`offset`" in OPERATIONAL_DOCTRINE
        assert says(OPERATIONAL_DOCTRINE, "the one subtype you need")

    def test_the_removed_tool_is_not_mentioned(self):
        assert "resolve_entities" not in build_system_prompt()


    def test_search_hits_are_read_for_what_the_thing_is(self):
        # #1208: a hit already says kind or individual, category, definition
        # and parents, so a searched thing needs no get_entity_category call.
        assert says(OPERATIONAL_DOCTRINE, "kind or an individual")
        assert says(OPERATIONAL_DOCTRINE, "to tell same-named things apart")
        assert says(OPERATIONAL_DOCTRINE, "A search hit already says this")

    def test_values_are_found_only_on_request(self):
        # search:hybrid leaves values out unless valuesOf names their kind.
        assert says(OPERATIONAL_DOCTRINE, "only with `valuesOf`")
        assert says(OPERATIONAL_DOCTRINE, "`valuesOf` 1733")

class TestPlatformDelta:
    def test_gel_exact_match_modifier_is_taught_with_its_reason(self):
        # The single most surprising GEL behaviour: a relation UID matches its
        # subtypes by default, so a query silently returns more than expected.
        assert "=4800" in PLATFORM_DELTA
        assert says(PLATFORM_DELTA, "subtypes")

    def test_gel_negation_constraint_is_stated(self):
        assert "!" in PLATFORM_DELTA
        assert says(PLATFORM_DELTA, "already defines")

    def test_methods_are_described_as_graph_resident_and_inherited(self):
        assert "list_methods" in PLATFORM_DELTA
        assert says(PLATFORM_DELTA, "supertype chain")

    def test_methods_are_listable_but_not_invocable(self):
        assert says(PLATFORM_DELTA, "cannot invoke")


class TestAssembly:
    def test_the_core_sections_are_always_present(self):
        prompt = build_system_prompt()
        for section in (SEMANTIC_GROUNDING, OPERATIONAL_DOCTRINE, PLATFORM_DELTA, ANSWERING):
            assert section.strip() in prompt

    def test_it_opens_by_saying_what_the_agent_is(self):
        assert build_system_prompt().startswith("You are NOUS")

    def test_derived_grounding_is_included_when_supplied(self):
        prompt = build_system_prompt(grounding="method definition kind: 1000000767")
        assert "1000000767" in prompt

    def test_it_takes_nothing_that_changes_per_turn(self):
        # The prompt is cached, and caching is a prefix match: anything that
        # varied between turns here would invalidate the whole conversation
        # cached behind it. The environment header used to be a parameter; it
        # now travels with the user's message. Grounding is resolved once per
        # process, so it is the only input left.
        import inspect

        assert list(inspect.signature(build_system_prompt).parameters) == ["grounding"]

    def test_it_is_the_same_bytes_every_time(self):
        assert build_system_prompt(grounding="g") == build_system_prompt(grounding="g")

    def test_it_tells_the_model_where_the_environment_now_is(self):
        # Otherwise a block at the top of the user's message reads as
        # something the user wrote.
        assert "<environment>" in ENVIRONMENT_DOCTRINE
        assert says(ENVIRONMENT_DOCTRINE, "added by NOUS, not the user")

    def test_it_says_earlier_results_are_shortened(self):
        # With the reason to act on it: call again rather than reconstruct —
        # a reconstructed result is exactly where a fabricated UID comes from.
        assert says(OPERATIONAL_DOCTRINE, "Earlier results are shortened")
        assert says(OPERATIONAL_DOCTRINE, "call the tool again")

    def test_omitted_sections_leave_no_blank_gaps(self):
        prompt = build_system_prompt()
        assert "\n\n\n" not in prompt

    def test_it_stays_within_a_sane_budget(self):
        # Not a style preference: this is prepended to every single turn, and
        # it competes for context with the graph data the agent actually
        # needs to reason over. Raised from 12,000 for the voice and entity
        # link guidance in Answering: the prompt is now cached, so each turn
        # re-reads it at about a tenth of the price, but the context it takes
        # is the same, so the budget stays.
        assert len(build_system_prompt()) < 13_000


class TestEnvironmentDoctrine:
    """#995. This prose is not decoration — it is the only thing standing
    between the agent and a cone that eats the context window, because there is
    no size cap anywhere by decision (ADR-027 §4)."""

    def test_the_environment_is_named_as_working_memory(self):
        # The reframing the whole issue rests on. Without it the agent treats
        # the environment as the user's property and asks before touching it.
        assert says(ENVIRONMENT_DOCTRINE, "working memory")

    def test_it_separates_loading_from_changing_the_graph(self):
        assert says(ENVIRONMENT_DOCTRINE, "not a change to the graph")
        assert says(ENVIRONMENT_DOCTRINE, "loading a fact does not make anything true")

    def test_it_says_not_to_ask_permission(self):
        assert says(ENVIRONMENT_DOCTRINE, "do not need permission")
        assert says(ENVIRONMENT_DOCTRINE, "should not ask for it")

    def test_it_instructs_proactive_loading(self):
        # "Waiting to be told" is the failure #995 was filed for.
        assert says(ENVIRONMENT_DOCTRINE, "without being asked")
        assert says(ENVIRONMENT_DOCTRINE, "waiting to be told")

    def test_it_keeps_a_reason_to_read_without_loading(self):
        # Fully proactive is not "load everything" — a count does not warrant
        # putting two thousand facts on someone's screen.
        assert says(ENVIRONMENT_DOCTRINE, "read without loading")
        assert says(ENVIRONMENT_DOCTRINE, "wants a number")

    def test_the_cone_is_discouraged_with_its_cost(self):
        assert says(ENVIRONMENT_DOCTRINE, "is almost always the right load")
        assert "load_all_related_facts" in ENVIRONMENT_DOCTRINE
        assert says(ENVIRONMENT_DOCTRINE, "thousands of facts")
        assert says(ENVIRONMENT_DOCTRINE, "no limit that will stop you")

    def test_it_forbids_answering_with_an_action(self):
        # Found live: the doctrine over-rotated, and the agent began replying
        # "Selected." to "what is X? give me its UID" — performing an
        # environment action INSTEAD of answering. "Prefer loading over
        # reading" reads as substitution unless the prompt says otherwise.
        assert says(ENVIRONMENT_DOCTRINE, "never instead of it")
        assert says(ENVIRONMENT_DOCTRINE, "loading is not an answer")
        assert says(ENVIRONMENT_DOCTRINE, "still answer the question")

    def test_answering_asks_for_a_conversational_voice(self):
        # Answers read as lists of UIDs and fact numbers without it.
        assert says(ANSWERING, "plain sentences")
        assert says(ANSWERING, "Leave UIDs, fact numbers and relation names out of the prose")

    def test_answering_writes_entities_as_clickable_links(self):
        # Viewfinder renders `entity:` links as "show in the graph" (its
        # components/Chat/entityLinks.ts); the UID rides in the link, not the
        # sentence. The format must match what Viewfinder parses.
        assert "`[name](entity:UID)`" in ANSWERING
        # #36: a number's UID is written encoded, as Viewfinder reads it (#33).
        assert "(entity:%2334E-1)" in ANSWERING
        assert says(ANSWERING, "Use only UIDs a tool gave you")

    def test_the_answer_goes_in_the_final_message(self):
        # Found live: asked "tell me about marc", the agent wrote the whole
        # description next to its load call — which the chat shows only as a
        # truncated progress note — and then replied "I've loaded and selected
        # Marc-Philippe". The answer existed; the user never saw it.
        assert says(ANSWERING, "Put the answer in your final message, after your last tool call")
        assert says(ANSWERING, "shown only as a brief progress note")

    def test_answering_repeats_the_rule(self):
        # Stated twice on purpose, in the two sections a model is most likely
        # to be reading when it decides how to reply.
        assert says(ANSWERING, "answer the question that was asked")
        assert says(ANSWERING, "never in place of it")

    def test_it_forbids_misattributing_its_own_changes(self):
        # An acceptance criterion, and unmeetable if the prompt is silent.
        assert says(ENVIRONMENT_DOCTRINE, "never report your own load")

    def test_clear_is_marked_destructive_with_the_alternative(self):
        assert says(ENVIRONMENT_DOCTRINE, "no undo")
        assert says(ENVIRONMENT_DOCTRINE, "unload_entities")

    def test_it_reaches_the_assembled_prompt(self):
        # A section that exists but is never assembled in changes nothing.
        assert "working memory" in build_system_prompt().lower()
