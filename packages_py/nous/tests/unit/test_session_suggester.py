"""Proposals for a modelling session's current step (#1170).

The model is scripted, never called: what is under test is what NOUS does with
an answer — which UIDs it lets through, how it shapes the proposals — and what
it tells the model about the step. Whether the model places a kind well is the
golden questions' business.

Async tests are marked one by one rather than with a module-level `pytestmark`
(pytest.ini is inert, see conftest.py), because this module mixes sync tests
in.
"""

import asyncio
from unittest.mock import MagicMock

import pytest
from langchain_core.messages import AIMessage
from langgraph.errors import GraphRecursionError

from src.services import session_suggester as module
from src.services.session_suggester import (
    SessionSuggester,
    SuggestionError,
    build_suggester_prompt,
    collect_uids,
    keep_within_constraints,
    parse_answer,
    render_step,
    seed_from_view_model,
    validate_answer,
)
from src.tools import Tool, ToolContext, ToolRegistry, build_registry
from src.tools.environment_tools import ENVIRONMENT_TOOLS

PHYSICAL_OBJECT = "730044"
BICYCLE = "1000123"
VEHICLE = "1000456"
BICYCLE_IN_ANOTHER_SENSE = "1000789"


def what_it_is_view_model(**overrides):
    """The first step of Define Kind of Physical Object, as Clarity2 sends it."""
    fields = [
        {
            "id": "name",
            "label": "Name",
            "required": True,
            "description": "What the new kind of physical object is called.",
            "valueType": "text",
            "sources": [{"kind": "context"}],
            "payloadPath": "name",
        },
        {
            "id": "supertype",
            "label": "Supertype",
            "required": True,
            "description": "The existing kind of physical object it is a special case of.",
            "valueType": "entity",
            "sources": [
                {
                    "kind": "search",
                    "search": {
                        "type": "constraint",
                        "uid": PHYSICAL_OBJECT,
                        "label": "kinds of physical object",
                    },
                },
                {"kind": "draft", "categories": ["physical-object"]},
                {
                    "kind": "child-procedure",
                    "procedureId": "DNKPO",
                    "label": "Define a new kind of physical object",
                },
            ],
            "payloadPath": "supertypes.0",
        },
        {
            "id": "definition",
            "label": "Definition",
            "required": True,
            "description": 'Finish the sentence "a <name> is a <supertype> …".',
            "valueType": "text",
            "sources": [{"kind": "context"}],
            "payloadPath": "definitions.0",
            "suggestDefinition": {"supertypeField": "supertype", "nameField": "name"},
        },
    ]
    vm = {
        "sessionId": "session-1",
        "stack": [
            {
                "frameId": "f1",
                "procedureId": "DNKPO",
                "currentStepId": "what",
                "label": "Define kind of physical object",
                "subjectName": "e-bike",
            }
        ],
        "activeFrame": {
            "frameId": "f1",
            "procedureId": "DNKPO",
            "currentStepId": "what",
            "label": "Define kind of physical object",
            "subjectName": "e-bike",
        },
        "currentStep": {
            "id": "what",
            "label": "What it is",
            "description": "Name the new kind and place it under its supertype.",
            "fields": fields,
        },
        "stepNumber": 1,
        "stepCount": 4,
        "resolvedFields": [
            {"spec": fields[0], "currentValue": "e-bike", "candidates": []},
            {
                "spec": fields[1],
                "currentValue": None,
                "candidates": [
                    {
                        "uid": VEHICLE,
                        "name": "vehicle",
                        "isDraft": False,
                        "source": "kg",
                        "rationale": "recently used",
                    }
                ],
            },
            {"spec": fields[2], "currentValue": "", "candidates": []},
        ],
        "drafts": [
            {
                "uid": "-1",
                "name": "cargo e-bike",
                "category": "physical-object",
                "procedureId": "DNKPO",
                "createdByFrameId": "f2",
                "complete": True,
            }
        ],
        "validationIssues": [],
        "status": "in-progress",
    }
    vm.update(overrides)
    return vm


def defining_aspects_view_model():
    """A row field: each row an aspect kind and its value."""
    field = {
        "id": "defining-aspects",
        "label": "Defining aspects",
        "required": False,
        "sources": [],
        "columns": [
            {
                "id": "aspect",
                "label": "Aspect",
                "required": True,
                "valueType": "entity",
                "sources": [
                    {"kind": "search", "search": {"type": "constraint", "uid": "790229"}},
                    {"kind": "child-procedure", "procedureId": "DNKA"},
                ],
            },
            {
                "id": "value",
                "label": "Value",
                "required": True,
                "valueType": "entity",
                "sources": [
                    {"kind": "search", "search": {"type": "values-of", "fromColumn": "aspect"}},
                    {"kind": "context"},
                ],
            },
            {
                "id": "per-whole",
                "label": "Per whole",
                "required": False,
                "valueType": "cardinality",
                "sources": [{"kind": "context"}],
            },
        ],
    }
    return {
        "sessionId": "session-2",
        "stack": [],
        "activeFrame": {"frameId": "f1", "procedureId": "DNKPO", "label": "Define kind"},
        "currentStep": {"id": "apart", "label": "What sets it apart", "fields": [field]},
        "stepNumber": 3,
        "stepCount": 4,
        "resolvedFields": [{"spec": field, "currentValue": [], "candidates": []}],
        "drafts": [],
    }


def ctx():
    return ToolContext(rest=MagicMock(), jwt="a.b.c", user_id="36")


# --------------------------------------------------------------------------
# The prompt and the step description
# --------------------------------------------------------------------------


class TestPrompt:
    def test_the_system_prompt_is_the_same_bytes_every_time(self):
        # Prompt caching is a prefix match; one varying byte re-bills
        # everything behind it.
        assert build_suggester_prompt() == build_suggester_prompt()

    def test_the_system_prompt_carries_nothing_about_the_request(self):
        prompt = build_suggester_prompt()
        assert "e-bike" not in prompt
        assert "session-1" not in prompt

    def test_the_system_prompt_says_never_invent_a_uid(self):
        assert "Never fabricate a UID" in build_suggester_prompt()


class TestRenderStep:
    def test_it_carries_the_step_and_its_fields(self):
        text = render_step(what_it_is_view_model())

        assert "What it is" in text
        assert "step 1 of 4" in text
        assert "`supertype`" in text
        assert "The existing kind of physical object it is a special case of." in text
        assert 'Finish the sentence "a <name> is a <supertype> …".' in text

    def test_it_carries_current_values_and_what_is_offered(self):
        text = render_step(what_it_is_view_model())

        assert 'Current value: "e-bike"' in text
        assert "vehicle (uid 1000456): recently used" in text
        assert 'defining "e-bike"' in text

    def test_it_names_the_search_root_and_the_define_new_procedure(self):
        text = render_step(what_it_is_view_model())

        assert f"kinds under uid {PHYSICAL_OBJECT}" in text
        assert "procedure DNKPO" in text
        assert "Suggest a definition" in text

    def test_it_lists_the_drafts(self):
        assert "cargo e-bike (uid -1, draft" in render_step(what_it_is_view_model())

    def test_it_lists_the_columns_of_a_row_field(self):
        text = render_step(defining_aspects_view_model())

        assert "`aspect`" in text and "`value`" in text
        assert 'the values of the kind in column "aspect" (search_text with valuesOf)' in text


# --------------------------------------------------------------------------
# What counts as seen
# --------------------------------------------------------------------------


class TestSeen:
    def test_uids_come_with_the_name_beside_them(self):
        seen = {}
        collect_uids(
            {
                "facts": [
                    {
                        "fact_uid": "2000001",
                        "lh_object_uid": BICYCLE,
                        "lh_object_name": "bicycle",
                        "rel_type_uid": "1146",
                        "rh_object_uid": VEHICLE,
                        "rh_object_name": "vehicle",
                    }
                ],
                "totalCount": 99,
                "page": 3,
            },
            seen,
        )

        assert seen[BICYCLE] == "bicycle"
        assert seen[VEHICLE] == "vehicle"
        # A count or a page number is not a UID.
        assert 99 not in seen and 3 not in seen

    def test_a_fact_or_collection_uid_is_not_an_entity_seen(self):
        seen = {}
        collect_uids(
            {"fact_uid": "2000001", "collection_uid": "1000000000", "lh_object_uid": BICYCLE},
            seen,
        )
        assert set(seen) == {BICYCLE}

    def test_lists_of_uids_are_collected(self):
        seen = {}
        # #36: UIDs are text; a number is not one, so it is never "seen".
        collect_uids({"uids": ["1", "2", 3, "#34E-1"]}, seen)
        assert set(seen) == {"1", "2", "#34E-1"}

    def test_the_step_seeds_its_own_entities(self):
        seen = seed_from_view_model(what_it_is_view_model())

        assert seen[VEHICLE] == "vehicle"  # a candidate
        assert PHYSICAL_OBJECT in seen  # the search root, itself in the cone
        assert "-1" not in seen  # drafts are checked separately


# --------------------------------------------------------------------------
# Parsing and validating the answer
# --------------------------------------------------------------------------


class TestParseAnswer:
    def test_a_bare_object(self):
        assert parse_answer('{"proposals": []}') == {"proposals": []}

    def test_a_fenced_object_with_prose_around_it(self):
        text = 'Here you go:\n```json\n{"proposals": [], "hints": []}\n```\nDone.'
        assert parse_answer(text) == {"proposals": [], "hints": []}

    def test_unreadable_text_is_a_plain_error(self):
        with pytest.raises(SuggestionError, match="could not be read"):
            parse_answer("I think the supertype is bicycle.")

    def test_no_text_is_a_plain_error(self):
        with pytest.raises(SuggestionError, match="no answer"):
            parse_answer("  ")


def validate(answer, vm=None, seen=None):
    vm = vm or what_it_is_view_model()
    base = seed_from_view_model(vm)
    base.update(seen or {})
    return validate_answer(answer, vm, base)


class TestValidateProposals:
    def test_a_uid_nobody_read_is_dropped(self):
        result = validate(
            {
                "proposals": [
                    {"fieldId": "supertype", "value": {"uid": "424242", "name": "bicycle"}},
                ]
            }
        )
        assert result["proposals"] == []

    def test_a_uid_a_tool_returned_is_kept_with_the_graphs_name(self):
        result = validate(
            {"proposals": [{"fieldId": "supertype", "value": {"uid": BICYCLE, "name": "bike"}}]},
            seen={BICYCLE: "bicycle"},
        )
        assert result["proposals"][0]["value"] == {
            "uid": BICYCLE,
            "name": "bicycle",
            "isDraft": False,
        }

    def test_a_number_uid_a_tool_returned_is_kept_as_text(self):
        # #36: a # number is a UID like any other, and never becomes an int.
        result = validate(
            {"proposals": [{"fieldId": "supertype", "value": {"uid": "#34E-1"}}]},
            seen={"#34E-1": "3.4"},
        )
        assert result["proposals"][0]["value"] == {"uid": "#34E-1", "name": "3.4", "isDraft": False}

    def test_a_uid_written_as_a_number_is_dropped(self):
        # Clarity2 refuses a number where a UID goes; the suggester never converts one.
        result = validate(
            {"proposals": [{"fieldId": "supertype", "value": {"uid": int(BICYCLE)}}]},
            seen={BICYCLE: "bicycle"},
        )
        assert result["proposals"] == []

    def test_a_candidate_the_step_offered_needs_no_read(self):
        result = validate({"proposals": [{"fieldId": "supertype", "value": {"uid": VEHICLE}}]})
        assert result["proposals"][0]["value"]["name"] == "vehicle"

    def test_a_draft_is_allowed_where_the_field_takes_drafts(self):
        result = validate({"proposals": [{"fieldId": "supertype", "value": {"uid": "-1"}}]})
        assert result["proposals"][0]["value"] == {
            "uid": "-1",
            "name": "cargo e-bike",
            "isDraft": True,
        }

    def test_an_unfinished_draft_or_the_frames_own_subject_is_refused(self):
        vm = what_it_is_view_model()
        vm["activeFrame"] = {"frameId": "f1"}
        vm["drafts"] = [
            {"uid": "-1", "name": "e-bike", "category": "physical-object",
             "procedureId": "DNKPO", "createdByFrameId": "f1", "complete": False},
            {"uid": "-2", "name": "hub motor", "category": "physical-object",
             "procedureId": "DNKPO", "createdByFrameId": "f2", "complete": False},
        ]
        result = validate(
            {"proposals": [
                {"fieldId": "supertype", "value": {"uid": "-1"}},
                {"fieldId": "supertype", "value": {"uid": "-2"}},
            ]},
            vm=vm,
        )
        assert result["proposals"] == []

    @pytest.mark.parametrize(
        "given,expected", [(1.7, 1.0), (-2, 0.0), ("0.4", 0.4), ("high", 0.5), (None, 0.5)]
    )
    def test_confidence_is_clamped(self, given, expected):
        result = validate(
            {"proposals": [{"fieldId": "supertype", "value": {"uid": VEHICLE}, "confidence": given}]}
        )
        assert result["proposals"][0]["confidence"] == expected

    def test_proposals_get_ids_in_order(self):
        result = validate(
            {
                "proposals": [
                    {"fieldId": "supertype", "value": {"uid": VEHICLE}},
                    {"fieldId": "definition", "value": "that is powered by an electric motor"},
                ]
            }
        )
        assert [p["id"] for p in result["proposals"]] == ["what-1", "what-2"]
        assert result["sessionId"] == "session-1"
        assert result["stepId"] == "what"

    def test_a_field_not_on_this_step_is_dropped(self):
        result = validate({"proposals": [{"fieldId": "synonyms", "value": "pedelec"}]})
        assert result["proposals"] == []

    def test_a_definition_is_cut_to_its_clause(self):
        result = validate(
            {
                "proposals": [
                    {
                        "fieldId": "definition",
                        "value": "is a bicycle that is powered by an electric motor",
                    }
                ]
            }
        )
        assert result["proposals"][0]["value"] == "that is powered by an electric motor"

    def test_a_typed_name_is_not_an_entity(self):
        # A new entity's name belongs in a "define new" hint, not a proposal.
        result = validate({"proposals": [{"fieldId": "supertype", "value": "electric bicycle"}]})
        assert result["proposals"] == []

    def test_alternatives_are_checked_like_the_proposal(self):
        result = validate(
            {
                "proposals": [
                    {
                        "fieldId": "supertype",
                        "value": {"uid": BICYCLE},
                        "alternatives": [
                            {"value": {"uid": VEHICLE}, "reasons": "broader"},
                            {"value": {"uid": "424242"}},  # never read
                            {"value": {"uid": BICYCLE}},  # the proposal itself
                            {"value": {"uid": VEHICLE}},  # twice
                        ],
                    }
                ]
            },
            seen={BICYCLE: "bicycle"},
        )
        assert result["proposals"][0]["alternatives"] == [
            {"value": {"uid": VEHICLE, "name": "vehicle", "isDraft": False}, "reasons": "broader"}
        ]

    def test_a_cell_of_a_row_field_needs_a_row_and_a_known_column(self):
        vm = defining_aspects_view_model()
        result = validate(
            {
                "proposals": [
                    {"fieldId": "defining-aspects", "value": "electric"},  # no cell
                    {"fieldId": "defining-aspects", "row": 0, "column": "colour", "value": "red"},
                    {"fieldId": "defining-aspects", "row": 0, "column": "value", "value": "electric"},
                ]
            },
            vm=vm,
        )
        assert [(p["row"], p["column"], p["value"]) for p in result["proposals"]] == [
            (0, "value", "electric")
        ]

    def test_a_cardinality_is_min_comma_max(self):
        vm = defining_aspects_view_model()
        result = validate(
            {
                "proposals": [
                    {"fieldId": "defining-aspects", "row": 0, "column": "per-whole", "value": "1, N"},
                    {"fieldId": "defining-aspects", "row": 1, "column": "per-whole", "value": "one"},
                ]
            },
            vm=vm,
        )
        assert [p["value"] for p in result["proposals"]] == ["1,n"]

    def test_a_fixed_choice_must_be_one_of_the_choices(self):
        vm = what_it_is_view_model()
        vm["currentStep"]["fields"].append(
            {
                "id": "involvement",
                "label": "Involved as",
                "required": True,
                "valueType": "text",
                "sources": [],
                "options": [{"value": "subject", "label": "Subject"}],
            }
        )
        result = validate(
            {
                "proposals": [
                    {"fieldId": "involvement", "value": "Subject"},
                    {"fieldId": "involvement", "value": "object"},
                ]
            },
            vm=vm,
        )
        assert [p["value"] for p in result["proposals"]] == ["subject"]


class TestValidateHints:
    def test_a_hint_takes_the_fields_define_new_procedure(self):
        result = validate(
            {"hints": [{"fieldId": "supertype", "name": "electric vehicle", "reason": "none yet"}]}
        )
        assert result["hints"] == [
            {
                "kind": "define-new",
                "fieldId": "supertype",
                "procedureId": "DNKPO",
                "name": "electric vehicle",
                "reason": "none yet",
            }
        ]

    def test_a_hint_for_a_field_without_define_new_is_dropped(self):
        result = validate({"hints": [{"fieldId": "name", "procedureId": "DNKPO", "name": "x"}]})
        assert result["hints"] == []

    def test_a_row_fields_hint_takes_its_columns_procedure(self):
        result = validate(
            {"hints": [{"fieldId": "defining-aspects", "procedureId": "DNKA", "name": "propulsion"}]},
            vm=defining_aspects_view_model(),
        )
        assert result["hints"][0]["procedureId"] == "DNKA"


class TestValidateExplanations:
    def test_they_are_trimmed_and_capped(self):
        result = validate({"explanations": [" A supertype is … ", "", 7] + ["x"] * 10})
        assert result["explanations"][0] == "A supertype is …"
        assert len(result["explanations"]) == module.MAX_EXPLANATIONS


# --------------------------------------------------------------------------
# The constraint check
# --------------------------------------------------------------------------


def hierarchy_registry(lineages, fails=()):
    """A registry whose hierarchy read answers from `lineages` {uid: [ancestors]}."""

    async def get_specialization_hierarchy(ctx, uid):
        if uid in fails:
            raise RuntimeError("Portal said no")
        chain = [uid] + lineages.get(uid, [])
        # Portal's shape for GET /entities/specialization-hierarchy/:uid.
        return {
            "success": True,
            "data": {
                "facts": [
                    {"lh_object_uid": lh, "rel_type_uid": "1146", "rh_object_uid": rh}
                    for lh, rh in zip(chain, chain[1:])
                ]
            },
        }

    return ToolRegistry(
        [
            Tool(
                name="get_specialization_hierarchy",
                description="",
                parameters={"type": "object", "properties": {}, "required": []},
                handler=get_specialization_hierarchy,
            )
        ]
    )


class TestKeepWithinConstraints:
    @pytest.mark.asyncio
    async def test_a_kind_outside_the_searched_cone_is_dropped(self):
        vm = what_it_is_view_model()
        suggestions = validate(
            {
                "proposals": [
                    {
                        "fieldId": "supertype",
                        "value": {"uid": BICYCLE_IN_ANOTHER_SENSE},
                        "alternatives": [{"value": {"uid": BICYCLE}}],
                    },
                    {
                        "fieldId": "supertype",
                        "value": {"uid": BICYCLE},
                        "alternatives": [{"value": {"uid": BICYCLE_IN_ANOTHER_SENSE}}],
                    },
                ]
            },
            seen={BICYCLE: "bicycle", BICYCLE_IN_ANOTHER_SENSE: "bicycle"},
        )
        registry = hierarchy_registry(
            {BICYCLE: [VEHICLE, PHYSICAL_OBJECT, "730000"], BICYCLE_IN_ANOTHER_SENSE: ["790229", "730000"]}
        )

        result = await keep_within_constraints(suggestions, vm, registry, ctx())

        assert [p["value"]["uid"] for p in result["proposals"]] == [BICYCLE]
        assert result["proposals"][0]["alternatives"] == []

    @pytest.mark.asyncio
    async def test_a_lineage_that_cannot_be_read_keeps_the_proposal(self):
        vm = what_it_is_view_model()
        suggestions = validate(
            {"proposals": [{"fieldId": "supertype", "value": {"uid": BICYCLE}}]},
            seen={BICYCLE: "bicycle"},
        )

        result = await keep_within_constraints(
            suggestions, vm, hierarchy_registry({}, fails={BICYCLE}), ctx()
        )

        assert len(result["proposals"]) == 1

    @pytest.mark.asyncio
    async def test_the_root_itself_and_drafts_need_no_read(self):
        vm = what_it_is_view_model()
        suggestions = validate(
            {
                "proposals": [
                    {"fieldId": "supertype", "value": {"uid": PHYSICAL_OBJECT}},
                    {"fieldId": "supertype", "value": {"uid": "-1"}},
                ]
            }
        )

        result = await keep_within_constraints(
            suggestions, vm, hierarchy_registry({}, fails={PHYSICAL_OBJECT, -1}), ctx()
        )

        assert len(result["proposals"]) == 2


# --------------------------------------------------------------------------
# The run
# --------------------------------------------------------------------------


def graph_registry():
    """search_text and get_specialization_hierarchy, answering about bicycles."""

    async def search_text(ctx, searchTerm):
        # search:hybrid's answer (#1208).
        return {
            "hits": [
                {
                    "uid": BICYCLE,
                    "name": "bicycle",
                    "matchedName": "bicycle",
                    "matchedVia": "1146",
                    "nature": "kind",
                    "category": "physical-object",
                    "definition": "",
                    "parents": [{"uid": VEHICLE, "name": "vehicle", "via": "1146"}],
                    "score": 1,
                    "sources": {"trgm": 1},
                }
            ]
        }

    registry = hierarchy_registry({BICYCLE: [VEHICLE, PHYSICAL_OBJECT, "730000"]})
    registry.register(
        Tool(
            name="search_text",
            description="search",
            parameters={
                "type": "object",
                "properties": {"searchTerm": {"type": "string"}},
                "required": ["searchTerm"],
            },
            handler=search_text,
        )
    )
    return registry


def scripted_graph(monkeypatch, answer, call_search=True, raises=None, captured=None):
    """Replace the ReAct graph: optionally call search_text, then answer."""

    def fake_create(model, tools, prompt=None, **kwargs):
        if captured is not None:
            captured["tools"] = [t.name for t in tools]
            captured["prompt"] = prompt
        graph = MagicMock()

        async def ainvoke(payload, config):
            if captured is not None:
                captured["payload"] = payload
                captured["config"] = config
            if raises is not None:
                raise raises
            if call_search:
                search = next(t for t in tools if t.name == "search_text")
                await search.ainvoke({"searchTerm": "bicycle"})
            return {"messages": [AIMessage(content=answer)]}

        graph.ainvoke = ainvoke
        return graph

    monkeypatch.setattr(module, "create_react_agent", fake_create)


ANSWER = """{
  "proposals": [
    {"fieldId": "supertype", "value": {"uid": "1000123", "name": "bicycle"}, "confidence": 0.9,
     "reasons": "An e-bike is a bicycle with a motor.", "alternatives": []},
    {"fieldId": "supertype", "value": {"uid": "5555555", "name": "made up"}, "confidence": 0.9,
     "reasons": "invented", "alternatives": []}
  ],
  "hints": [],
  "explanations": ["A supertype is the kind the new kind is a special case of."]
}"""


class TestSuggest:
    def test_the_default_registry_is_read_only(self):
        suggester = SessionSuggester(model=MagicMock())
        names = set(suggester.registry.names())

        assert names == set(build_registry().names())
        assert not names & {t.name for t in ENVIRONMENT_TOOLS}

    @pytest.mark.asyncio
    async def test_only_uids_read_during_the_run_survive(self, monkeypatch):
        captured = {}
        scripted_graph(monkeypatch, ANSWER, captured=captured)
        suggester = SessionSuggester(
            registry=graph_registry(), model=MagicMock(), cache_control=None
        )

        result = await suggester.suggest(what_it_is_view_model(), ctx())

        assert [p["value"]["uid"] for p in result["proposals"]] == [BICYCLE]
        assert result["proposals"][0]["id"] == "what-1"
        assert result["explanations"] == [
            "A supertype is the kind the new kind is a special case of."
        ]
        # Bounded, and the step travels in the user message, not the prompt.
        assert captured["config"]["recursion_limit"] == module.SUGGEST_RECURSION_LIMIT
        assert "e-bike" in captured["payload"]["messages"][0]["content"]
        assert captured["prompt"] == build_suggester_prompt()

    @pytest.mark.asyncio
    async def test_what_one_run_read_is_not_seen_by_the_next(self, monkeypatch):
        suggester = SessionSuggester(registry=graph_registry(), model=MagicMock())
        scripted_graph(monkeypatch, ANSWER)
        await suggester.suggest(what_it_is_view_model(), ctx())

        scripted_graph(monkeypatch, ANSWER, call_search=False)
        result = await suggester.suggest(what_it_is_view_model(), ctx())

        assert result["proposals"] == []

    @pytest.mark.asyncio
    async def test_an_unreadable_answer_is_a_plain_error(self, monkeypatch):
        scripted_graph(monkeypatch, "Sorry, I could not work it out.")
        suggester = SessionSuggester(registry=graph_registry(), model=MagicMock())

        with pytest.raises(SuggestionError, match="could not be read"):
            await suggester.suggest(what_it_is_view_model(), ctx())

    @pytest.mark.asyncio
    async def test_a_run_that_does_not_converge_is_a_plain_error(self, monkeypatch):
        scripted_graph(monkeypatch, ANSWER, raises=GraphRecursionError("too many"))
        suggester = SessionSuggester(registry=graph_registry(), model=MagicMock())

        with pytest.raises(SuggestionError, match="step limit"):
            await suggester.suggest(what_it_is_view_model(), ctx())

    @pytest.mark.asyncio
    async def test_a_slow_run_times_out(self, monkeypatch):
        def fake_create(model, tools, prompt=None, **kwargs):
            graph = MagicMock()

            async def ainvoke(payload, config):
                await asyncio.sleep(5)

            graph.ainvoke = ainvoke
            return graph

        monkeypatch.setattr(module, "create_react_agent", fake_create)
        suggester = SessionSuggester(
            registry=graph_registry(), model=MagicMock(), timeout_seconds=0.01
        )

        with pytest.raises(SuggestionError, match="too long"):
            await suggester.suggest(what_it_is_view_model(), ctx())

    @pytest.mark.asyncio
    async def test_any_other_failure_is_worded_for_the_person(self, monkeypatch):
        scripted_graph(monkeypatch, ANSWER, raises=RuntimeError("model 529"))
        suggester = SessionSuggester(registry=graph_registry(), model=MagicMock())

        with pytest.raises(SuggestionError, match="could not suggest anything"):
            await suggester.suggest(what_it_is_view_model(), ctx())

    @pytest.mark.asyncio
    async def test_a_step_without_fields_is_refused_before_any_run(self, monkeypatch):
        vm = what_it_is_view_model(currentStep={"id": "done", "label": "Done", "fields": []})
        suggester = SessionSuggester(registry=graph_registry(), model=MagicMock())

        with pytest.raises(SuggestionError, match="no fields"):
            await suggester.suggest(vm, ctx())
