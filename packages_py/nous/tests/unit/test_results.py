"""What the model is shown of a tool result (results.py).

Two savings, each with a property that must not be traded for it:

  * **Compaction** cuts fact rows to what they mean — and must keep every field
    that carries meaning when it is set, or answers get worse to save tokens.
  * **Shortening earlier turns** replaces old results with one line — and must
    leave the current turn alone, keep failures visible, keep the UIDs the
    agent found, and render the same history to the same bytes every call, or
    the prompt cache it depends on never hits.
"""

import json

from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from src.agent.results import (
    EARLIER_ENVIRONMENT,
    KEEP_UNDER_CHARS,
    MAX_NAMED_ENTITIES,
    NO_REPLY,
    TOOL_ERROR_PREFIX,
    compact,
    compact_fact,
    environment_block,
    fit,
    is_fact_row,
    make_shrink_hook,
    shorten,
    shrink_earlier_turns,
    shrink_hook,
)


def row(fact_uid=1, lh=(10, "car"), rel=(1146, "is a specialization of"), rh=(20, "vehicle"), **extra):
    base = {
        "fact_uid": fact_uid,
        "lh_object_uid": lh[0],
        "lh_object_name": lh[1],
        "rel_type_uid": rel[0],
        "rel_type_name": rel[1],
        "rh_object_uid": rh[0],
        "rh_object_name": rh[1],
        "author": "someone@example.com",
        "collection_name": "Marc's Facts",
        "approval_status": "accepted",
        "created_at": "2026-03-30T17:27:53.890693",
    }
    base.update(extra)
    return base


def big_result(n=40):
    """A tool result comfortably over the keep-whole threshold."""
    facts = [
        compact_fact(row(fact_uid=i, lh=(1000 + i, f"thing {i}"), rh=(20, "vehicle")))
        for i in range(n)
    ]
    text = json.dumps({"facts": facts, "totalCount": n})
    assert len(text) > KEEP_UNDER_CHARS
    return text


# --------------------------------------------------------------------------
# Compaction
# --------------------------------------------------------------------------


class TestCompaction:
    def test_a_fact_row_keeps_its_triple_and_uids(self):
        assert compact_fact(row()) == {
            "fact_uid": 1,
            "lh_object_uid": 10,
            "lh_object_name": "car",
            "rel_type_uid": 1146,
            "rel_type_name": "is a specialization of",
            "rh_object_uid": 20,
            "rh_object_name": "vehicle",
        }

    def test_bookkeeping_and_personal_data_are_dropped(self):
        fact = compact_fact(row())
        for dropped in ("author", "collection_name", "approval_status", "created_at"):
            assert dropped not in fact

    def test_optional_meaning_is_kept_when_set(self):
        fact = compact_fact(
            row(
                partial_definition="a wheeled vehicle",
                uom_uid=570423,
                uom_name="metre",
                intention="possible",
                rh_role_uid=4729,
                rh_role_name="relator",
            )
        )
        assert fact["partial_definition"] == "a wheeled vehicle"
        assert fact["uom_name"] == "metre"
        assert fact["intention"] == "possible"
        assert fact["rh_role_name"] == "relator"

    def test_empty_optional_fields_are_dropped(self):
        # The fact-insert path stores '' rather than NULL in unset columns.
        fact = compact_fact(row(partial_definition="", uom_uid=None, remarks=""))
        assert "partial_definition" not in fact
        assert "uom_uid" not in fact
        assert "remarks" not in fact

    def test_a_full_definition_repeating_the_partial_one_is_dropped(self):
        same = compact_fact(row(partial_definition="text", full_definition="text"))
        different = compact_fact(row(partial_definition="text", full_definition="more text"))
        assert "full_definition" not in same
        assert different["full_definition"] == "more text"

    def test_rows_are_found_wherever_they_sit(self):
        # Portal is not uniform: facts, entity.facts, groundingFacts, bare lists.
        result = compact(
            {
                "entity": {"facts": [row()]},
                "groundingFacts": [row(fact_uid=2)],
                "totalCount": 2,
            }
        )
        assert "author" not in result["entity"]["facts"][0]
        assert "author" not in result["groundingFacts"][0]
        assert result["totalCount"] == 2
        assert compact([row()])[0]["fact_uid"] == 1

    def test_things_that_are_not_fact_rows_pass_through(self):
        model = {"success": True, "model": {"uid": 1, "name": "San Francisco"}}
        assert compact(model) == model
        assert compact("TOOL_ERROR: nope") == "TOOL_ERROR: nope"
        assert compact([]) == []

    def test_a_dict_is_a_fact_row_only_with_a_triple(self):
        assert is_fact_row(row())
        assert not is_fact_row({"fact_uid": 1})
        assert not is_fact_row({"uid": 1, "name": "x"})


# --------------------------------------------------------------------------
# The size guard (#999)
# --------------------------------------------------------------------------


def size(value):
    return len(json.dumps(value, ensure_ascii=False, default=str))


class TestFit:
    LIMIT = 5_000

    def test_an_answer_under_the_limit_is_the_same_object(self):
        answer = {"facts": [row()], "totalCount": 1}
        assert fit(answer, self.LIMIT) is answer

    def test_a_big_list_is_halved_until_it_fits_and_says_how_many_went(self):
        answer = {"facts": [compact_fact(row(fact_uid=i)) for i in range(400)], "totalCount": 400}
        cut = fit(answer, self.LIMIT)
        assert size(cut) <= self.LIMIT
        assert cut["facts"] == answer["facts"][: len(cut["facts"])]
        assert len(cut["facts"]) + cut["factsOmitted"] == 400
        assert cut["totalCount"] == 400
        assert "cut to stay under 5000" in cut["cutNote"]

    def test_the_caller_s_answer_is_left_whole(self):
        answer = {"facts": [compact_fact(row(fact_uid=i)) for i in range(400)]}
        fit(answer, self.LIMIT)
        assert len(answer["facts"]) == 400

    def test_nested_lists_are_cut_too(self):
        answer = {"entity": {"facts": [compact_fact(row(fact_uid=i)) for i in range(400)]}}
        cut = fit(answer, self.LIMIT)
        assert size(cut) <= self.LIMIT
        assert cut["entity"]["factsOmitted"] > 0

    def test_a_bare_list_comes_back_wrapped_with_its_count(self):
        answer = [compact_fact(row(fact_uid=i)) for i in range(400)]
        cut = fit(answer, self.LIMIT)
        assert size(cut) <= self.LIMIT
        assert len(cut["items"]) + cut["itemsOmitted"] == 400

    def test_one_huge_text_is_shortened_and_says_so(self):
        answer = {"definition": "x" * 50_000, "uid": 1}
        cut = fit(answer, self.LIMIT)
        assert size(cut) <= self.LIMIT
        assert "more characters]" in cut["definition"]
        assert cut["uid"] == 1

    def test_a_big_plain_string_is_shortened(self):
        cut = fit("y" * 50_000, self.LIMIT)
        assert len(cut) <= self.LIMIT
        assert cut.endswith("more characters]")

    def test_a_failure_is_never_cut(self):
        failure = f"{TOOL_ERROR_PREFIX}: get_model failed: " + "z" * 50_000
        assert fit(failure, self.LIMIT) == failure

    def test_the_same_answer_is_always_cut_the_same_way(self):
        answer = {
            "facts": [compact_fact(row(fact_uid=i)) for i in range(400)],
            "groundingFacts": [compact_fact(row(fact_uid=i)) for i in range(300)],
        }
        assert fit(answer, self.LIMIT) == fit(answer, self.LIMIT)


# --------------------------------------------------------------------------
# The one-line stand-in
# --------------------------------------------------------------------------


class TestShorten:
    def test_a_page_says_which_part_of_the_whole_it_was(self):
        # #999: a stand-in for one page of a cone must not read as the cone.
        facts = [compact_fact(row(fact_uid=i, lh=(1000 + i, f"thing {i}"))) for i in range(100)]
        content = json.dumps(
            {"cone": facts, "totalCount": 3586, "offset": 100, "shown": 100, "truncated": True}
        )
        line = shorten("get_subtypes_cone", content)
        assert "100 facts (101 to 200 of 3586)" in line
        assert shorten("get_subtypes_cone", content) == line  # same bytes every call

    def test_a_whole_answer_names_no_range(self):
        facts = [compact_fact(row(fact_uid=i, lh=(1000 + i, f"thing {i}"))) for i in range(40)]
        content = json.dumps({"facts": facts, "totalCount": 40})
        assert " of 40)" not in shorten("get_all_related_facts", content)

    def test_a_load_reply_gives_its_true_count(self):
        facts = [compact_fact(row(fact_uid=i, lh=(1000 + i, f"thing {i}"))) for i in range(50)]
        content = json.dumps({"facts": facts, "totalCount": 4000, "shown": 50, "truncated": True})
        assert "(1 to 50 of 4000)" in shorten("load_subtypes_cone", content)

    def test_it_names_the_entities_with_their_uids(self):
        text = json.dumps({"facts": [compact_fact(row())]})

        line = shorten("get_all_related_facts", text)

        # The UIDs survive: the agent may use only UIDs a tool gave it, and a
        # stand-in that dropped them would push it into searching again.
        assert "car (10)" in line
        assert "vehicle (20)" in line
        assert "1 fact" in line
        assert "get_all_related_facts again" in line

    def test_a_long_entity_list_is_capped(self):
        line = shorten("get_subtypes_cone", big_result(40))

        assert "40 facts" in line
        # 40 lh entities plus the shared rh one.
        assert f"and {41 - MAX_NAMED_ENTITIES} more" in line

    def test_search_hits_are_named_with_their_uids(self):
        # search_text answers hits, not fact rows (#1208).
        hits = [
            {"uid": 5295, "name": "table", "nature": "kind"},
            {"uid": 1000000146, "name": "table-001", "nature": "individual"},
            {"uid": 610122, "name": "table"},
        ]

        line = shorten("search_text", json.dumps({"hits": hits}))

        # The nature survives, so "are those kinds?" needs no lookup per hit.
        assert (
            "3 hits: table (5295, kind), table-001 (1000000146, individual), "
            "table (610122)"
        ) in line
        assert "search_text again" in line

    def test_a_long_hit_list_is_capped(self):
        hits = [{"uid": uid, "name": f"thing {uid}"} for uid in range(25)]

        line = shorten("search_text", json.dumps({"hits": hits}))

        assert "25 hits" in line
        assert f"and {25 - MAX_NAMED_ENTITIES} more" in line

    def test_no_hits_says_how_big_it_was(self):
        line = shorten("search_text", json.dumps({"hits": []}))

        assert "characters" in line

    def test_something_without_fact_rows_says_how_big_it_was(self):
        line = shorten("get_model", "x" * 5000)

        assert "5000 characters" in line
        assert "get_model again" in line


# --------------------------------------------------------------------------
# Shortening earlier turns
# --------------------------------------------------------------------------


def conversation(first_result, current_result="current"):
    """Two turns: a finished one, and the one in progress."""
    return [
        HumanMessage(content="tell me about cars", id="h1"),
        AIMessage(
            content=[
                {"type": "thinking", "thinking": "search first", "signature": "sig-1"},
                {"type": "text", "text": "Searching."},
            ],
            tool_calls=[{"name": "search_text", "args": {"searchTerm": "car"}, "id": "c1"}],
            id="a1",
        ),
        ToolMessage(content=first_result, tool_call_id="c1", name="search_text", id="t1"),
        AIMessage(content="A car is a vehicle.", id="a2"),
        HumanMessage(content="and its parent?", id="h2"),
        AIMessage(
            content=[
                {"type": "thinking", "thinking": "look up 20", "signature": "sig-2"},
            ],
            tool_calls=[{"name": "get_model", "args": {"uid": 20}, "id": "c2"}],
            id="a3",
        ),
        ToolMessage(content=current_result, tool_call_id="c2", name="get_model", id="t2"),
    ]


class TestShrinkEarlierTurns:
    def test_a_large_earlier_result_is_shortened(self):
        shown = shrink_earlier_turns(conversation(big_result()))

        earlier_result = shown[2]
        assert earlier_result.content.startswith("[Shortened")
        # Still answers the call it belongs to.
        assert earlier_result.tool_call_id == "c1"

    def test_the_current_turn_is_left_alone(self):
        current = big_result(60)
        shown = shrink_earlier_turns(conversation(big_result(), current_result=current))

        assert shown[-1].content == current
        # Its thinking goes back unchanged: the model is still in that turn.
        assert shown[-2].content[0]["type"] == "thinking"

    def test_a_small_earlier_result_is_kept_whole(self):
        small = '{"category": "physical object"}'
        shown = shrink_earlier_turns(conversation(small))

        assert shown[2].content == small

    def test_an_earlier_failure_stays_visible(self):
        # "That call failed" and "that call found nothing" must stay
        # distinguishable in every later turn, not only the one it happened in.
        failure = f"{TOOL_ERROR_PREFIX}: search_text failed: " + "x" * 2000
        shown = shrink_earlier_turns(conversation(failure))

        assert shown[2].content == failure

    def test_thinking_is_dropped_from_earlier_turns(self):
        # Shortening edits the history; models that bind thinking to the exact
        # history it came from reject a replayed block whose history changed.
        shown = shrink_earlier_turns(conversation(big_result()))

        earlier_assistant = shown[1]
        assert [block["type"] for block in earlier_assistant.content] == ["text"]
        assert earlier_assistant.tool_calls[0]["id"] == "c1"

    def test_an_earlier_reply_that_was_only_thinking_is_not_left_empty(self):
        # An assistant message with no content is a 400 from the API.
        messages = conversation(big_result())
        messages[3] = AIMessage(
            content=[{"type": "thinking", "thinking": "hmm", "signature": "s"}], id="a2"
        )

        shown = shrink_earlier_turns(messages)

        assert shown[3].content == [{"type": "text", "text": NO_REPLY}]

    def test_the_stored_history_is_not_changed(self):
        messages = conversation(big_result())
        before = [m.model_dump() for m in messages]

        shrink_earlier_turns(messages)

        assert [m.model_dump() for m in messages] == before

    def test_the_same_history_renders_the_same_every_call(self):
        # The prompt cache matches on bytes; a stand-in that came out
        # differently on the next call would miss the cache it exists for.
        messages = conversation(big_result())

        first = [m.model_dump() for m in shrink_earlier_turns(messages)]
        second = [m.model_dump() for m in shrink_earlier_turns(messages)]

        assert first == second

    def test_a_first_turn_has_nothing_to_shorten(self):
        messages = conversation(big_result())[:3]

        assert shrink_earlier_turns(messages) == messages

    def test_an_earlier_environment_block_is_cut_to_one_line(self):
        # Every turn carries the current contents; an earlier copy is only ever
        # out of date, and two copies side by side invite the model to mix them.
        messages = conversation(big_result())
        messages[0] = HumanMessage(
            content=[environment_block("# Right now\n3 facts are loaded"), {"type": "text", "text": "hi"}],
            id="h1",
        )
        messages[4] = HumanMessage(
            content=[environment_block("# Right now\n5 facts are loaded"), {"type": "text", "text": "and?"}],
            id="h2",
        )

        shown = shrink_earlier_turns(messages)

        assert shown[0].content[0]["text"] == EARLIER_ENVIRONMENT
        assert shown[0].content[1]["text"] == "hi"
        # The current turn's copy is the one the model reads.
        assert "5 facts are loaded" in shown[4].content[0]["text"]

    def test_the_end_of_the_previous_turn_carries_the_cache_marker(self):
        marker = {"type": "ephemeral"}

        shown = shrink_earlier_turns(conversation(big_result()), cache_control=marker)

        end_of_previous_turn = shown[3]
        assert end_of_previous_turn.content == [
            {"type": "text", "text": "A car is a vehicle.", "cache_control": marker}
        ]
        # Only there: nothing else in the history is marked.
        others = [m for i, m in enumerate(shown) if i != 3]
        assert "cache_control" not in str([m.content for m in others])

    def test_earlier_replies_render_the_same_marked_or_not(self):
        # A reply is marked in the turn after it and unmarked in every turn
        # after that. Both must be the same blocks, or the prefix the marker
        # cached would not match the next time round.
        marker = {"type": "ephemeral"}
        messages = conversation(big_result())
        later = messages + [
            AIMessage(content="It is a vehicle.", id="a4"),
            HumanMessage(content="and then?", id="h3"),
        ]

        marked_now = shrink_earlier_turns(messages, cache_control=marker)[3]
        unmarked_later = shrink_earlier_turns(later, cache_control=marker)[3]

        without = [{k: v for k, v in b.items() if k != "cache_control"} for b in marked_now.content]
        assert without == unmarked_later.content

    def test_no_marker_without_a_cache_control(self):
        shown = shrink_earlier_turns(conversation(big_result()))
        assert "cache_control" not in str([m.content for m in shown])

    def test_the_hook_carries_its_marker(self):
        marker = {"type": "ephemeral"}
        update = make_shrink_hook(marker)({"messages": conversation(big_result())})
        assert update["llm_input_messages"][3].content[-1]["cache_control"] == marker

    def test_the_hook_shows_the_model_without_writing_state(self):
        messages = conversation(big_result())

        update = shrink_hook({"messages": messages})

        # `llm_input_messages` goes to the model; returning `messages` would
        # overwrite the stored conversation.
        assert set(update) == {"llm_input_messages"}
        assert update["llm_input_messages"][2].content.startswith("[Shortened")
