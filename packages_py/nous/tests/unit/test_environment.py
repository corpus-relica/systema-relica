"""Environment awareness (#988, reversed in part by #995).

#988's criterion was "loading a cone produces a SUMMARIZED EnvironmentDiff" —
a 312-fact cone rendering as a phrase rather than 312 rows. **#995 reverses
that** (ADR-027): the environment is the agent's working memory, and a working
memory it can count but not read is not one. Diffs are now literal, with the
characterization surviving as a label above the rows rather than instead of
them.

What did not change, and still matters most: a dropped event heals on the next
turn instead of leaving the picture quietly wrong.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock

from src.environment import EnvironmentTracker, characterize
from src.environment.tracker import (
    LOADED_FACTS,
    UNLOADED_FACTS,
    SELECTED_ENTITY,
    SELECTED_NONE,
    SELECTED_FACT,
    DESELECTED_FACT,
)


def cone_facts(n, rh_name="physical object", start=1):
    """A subtypes cone, as Aperture would deliver it."""
    return [
        {
            "fact_uid": str(start + i),
            "lh_object_uid": str(900000 + i),
            "lh_object_name": f"kind {i}",
            "rel_type_uid": "1146",
            "rel_type_name": "is a specialization of",
            "rh_object_uid": "730044",
            "rh_object_name": rh_name,
        }
        for i in range(n)
    ]


def wrapped(body):
    """Portal forwards environment events as {payload: {...}}."""
    return {"payload": body}


@pytest.fixture
def tracker():
    return EnvironmentTracker(environment_id="12")


class TestCharacterize:
    def test_a_cone_is_named_by_its_target(self):
        assert characterize(cone_facts(312)) == "subtypes of 'physical object'"

    def test_a_classification_set_is_named(self):
        facts = [
            {
                "fact_uid": str(i),
                "rel_type_uid": "1225",
                "rel_type_name": "is classified as a",
                "rh_object_name": "city",
            }
            for i in range(20)
        ]
        assert characterize(facts) == "instances of 'city'"

    def test_a_cone_spanning_many_parents_is_still_named(self):
        # A real cone is `child > 1146 > its own parent` all the way down, so
        # no single target dominates. Naming only the relation used to leave a
        # dangling "subtypes of" — which is what a live cone load produced.
        facts = [
            {
                "fact_uid": str(i),
                "rel_type_uid": "1146",
                "rel_type_name": "is a specialization of",
                "rh_object_name": f"parent {i}",
            }
            for i in range(8)
        ]
        assert characterize(facts) == "a subtype hierarchy"

    def test_a_mixed_batch_has_no_shape(self):
        # Describing a mixed batch by its plurality would mislead more than
        # saying nothing. None, not a count — the caller already knows the
        # count, and "+34 facts (34 facts)" is worse than "+34 facts".
        facts = [
            {"fact_uid": str(i), "rel_type_uid": str(1146 + (i % 7)), "rh_object_name": f"x{i}"}
            for i in range(14)
        ]
        assert characterize(facts) is None

    def test_empty_batch(self):
        assert characterize([]) is None

    def test_facts_without_relations_have_no_shape(self):
        assert characterize([{"fact_uid": "1"}, {"fact_uid": "2"}]) is None


@pytest.mark.asyncio
class TestEventTracking:
    async def test_a_cone_load_is_summarized_in_summary_and_literal_in_render(
        self, tracker
    ):
        # #988 asserted the facts were NOT carried. #995 reverses that: they
        # are, and `render()` is where the agent sees them. `summary()` keeps
        # the one-line form for logs and for callers that want only scale.
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(312)}))

        diff = tracker.diff_since(start)

        assert diff.facts_loaded == 312
        assert diff.summary() == (
            "+312 facts (subtypes of 'physical object'). "
            "312 facts loaded in total."
        )
        assert len(diff.loaded[0].facts) == 312
        assert diff.render().count("\n") >= 312

    async def test_unwrapped_payloads_are_tolerated(self, tracker):
        await tracker._on_loaded({"facts": cone_facts(3)})
        assert len(tracker.fact_uids) == 3

    async def test_unload_removes_facts(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(5)}))
        start = tracker.checkpoint()

        await tracker._on_unloaded(wrapped({"factUids": ["1", "2", "3"]}))

        diff = tracker.diff_since(start)
        assert diff.facts_unloaded == 3
        assert tracker.fact_uids == {"4", "5"}
        assert diff.total_facts == 2

    async def test_selection_is_tracked(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_entity_selected(wrapped({"entityUid": "730044"}))

        diff = tracker.diff_since(start)
        assert diff.selected_entity == "730044"
        assert tracker.selected_entity_uid == "730044"
        assert "selected entity 730044" in diff.summary()

    async def test_deselection_supersedes_selection(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_entity_selected(wrapped({"entityUid": "730044"}))
        await tracker._on_entity_deselected(wrapped({}))

        diff = tracker.diff_since(start)
        assert diff.selected_entity is None
        assert diff.deselected_entity
        assert "cleared entity selection" in diff.summary()

    async def test_fact_selection_is_tracked(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_fact_selected(wrapped({"factUid": "5001"}))

        assert tracker.diff_since(start).selected_fact == "5001"

    async def test_repeated_loads_accumulate_distinct_descriptions(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(10, "physical object")}))
        await tracker._on_loaded(
            wrapped({"facts": cone_facts(4, "occurrence", start=100)})
        )

        diff = tracker.diff_since(start)
        assert diff.facts_loaded == 14
        # One batch per load, each keeping its own label — two separate
        # gestures, not one pile of fourteen.
        assert [b.description for b in diff.loaded] == [
            "subtypes of 'physical object'",
            "subtypes of 'occurrence'",
        ]

    async def test_checkpoints_scope_the_diff(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(5)}))
        marker = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(3, start=50)}))

        # Only what happened after the marker.
        assert tracker.diff_since(marker).facts_loaded == 3
        assert tracker.diff_since(0).facts_loaded == 8

    async def test_no_changes_reads_as_such(self, tracker):
        diff = tracker.diff_since(tracker.checkpoint())
        assert diff.empty
        assert diff.summary() == "No changes to the environment."


@pytest.mark.asyncio
class TestTheShapesPortalActuallySends:
    """Taken from the emitters, not invented: Aperture's events as Portal
    forwards them (`{payload: ...}`, aperture.gateway.ts), and the gateway's
    own broadcasts (`{data: ...}`, portal.gateway.ts). The handlers were first
    written against guessed keys — `entityUid`, `factUid`, `newName` — which
    no emitter sends; it went unnoticed because the recovery offset crashed
    every handler before it read anything."""

    async def test_an_entity_selection_carries_uid(self, tracker):
        await tracker._on_entity_selected(
            {"payload": {"uid": "730044", "userId": 7, "environmentId": "12", "origin": "agent"}}
        )
        assert tracker.selected_entity_uid == "730044"

    async def test_a_fact_selection_carries_uid(self, tracker):
        await tracker._on_fact_selected(
            {"payload": {"uid": "2000000144", "userId": 7, "environmentId": "12"}}
        )
        assert tracker.selected_fact_uid == "2000000144"

    async def test_a_rename_is_wrapped_in_data(self, tracker):
        marker = tracker.checkpoint()

        await tracker._on_renamed({"data": {"entity_uid": "42", "new_name": "Jack London Square"}})

        assert tracker.diff_since(marker).renamed == ["Jack London Square"]

    async def test_a_load_carries_facts_and_origin(self, tracker):
        marker = tracker.checkpoint()

        await tracker._on_loaded(
            {"payload": {"facts": cone_facts(2), "userId": 7, "environmentId": "12", "origin": "agent"}}
        )

        [batch] = tracker.diff_since(marker).loaded
        assert batch.by_agent and len(batch.facts) == 2


@pytest.mark.asyncio
class TestSubscription:
    async def test_every_forwarded_event_is_subscribed(self, tracker):
        session = MagicMock()
        session.on = MagicMock()

        tracker.subscribe(session)

        subscribed = {call.args[0] for call in session.on.call_args_list}
        for event in (
            LOADED_FACTS, UNLOADED_FACTS, SELECTED_ENTITY,
            SELECTED_NONE, SELECTED_FACT, DESELECTED_FACT,
            "entity:renamed", "fact:updated",
        ):
            assert event in subscribed


@pytest.mark.asyncio
class TestReconcile:
    async def test_a_missed_load_heals(self, tracker):
        # The reason reconcile exists: an event dropped during a reconnect
        # would otherwise leave the picture wrong forever, with no signal.
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(5)}}
        )

        drifted = await tracker.reconcile(rest, "jwt")

        assert drifted
        assert tracker.fact_uids == {"1", "2", "3", "4", "5"}

    async def test_what_reconcile_healed_shows_up_in_the_diff(self, tracker):
        # Found live: reconcile fixed the fact set but reported "No changes",
        # so the correction was invisible — the quietly-wrong failure that
        # reconciling is supposed to prevent. It also matters when the event
        # stream is down, since reconcile is then the ONLY thing that notices.
        start = tracker.checkpoint()
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(13)}}
        )

        await tracker.reconcile(rest, "jwt")

        diff = tracker.diff_since(start)
        assert not diff.empty
        assert diff.facts_loaded == 13
        assert diff.total_facts == 13
        # Characterized, not merely counted — a healed cone still reads as one.
        assert "+13 facts (subtypes of 'physical object')" in diff.summary()

    async def test_reconcile_reports_removals_too(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(10)}))
        start = tracker.checkpoint()

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(3)}}
        )
        await tracker.reconcile(rest, "jwt")

        diff = tracker.diff_since(start)
        assert diff.facts_unloaded == 7

    async def test_a_clean_reconcile_records_nothing(self, tracker):
        # No drift must not manufacture a change; otherwise every turn would
        # report activity that never happened.
        await tracker._on_loaded(wrapped({"facts": cone_facts(5)}))
        start = tracker.checkpoint()

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(5)}}
        )
        await tracker.reconcile(rest, "jwt")

        assert tracker.diff_since(start).empty

    async def test_events_and_reconcile_do_not_double_count(self, tracker):
        # The stream delivered them, so reconcile finds no drift and adds
        # nothing on top.
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(5)}))

        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(5)}}
        )
        await tracker.reconcile(rest, "jwt")

        assert tracker.diff_since(start).facts_loaded == 5

    async def test_agreement_reports_no_drift(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(5)}))
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(5)}}
        )

        assert not await tracker.reconcile(rest, "jwt")

    async def test_stale_local_facts_are_dropped(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(10)}))
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"environment": {"id": 12, "facts": cone_facts(2)}}
        )

        assert await tracker.reconcile(rest, "jwt")
        assert tracker.fact_uids == {"1", "2"}

    async def test_selection_is_recovered_from_portals_camelCase_keys(
        self, tracker
    ):
        # Found live in #989: Portal answers /environment/retrieve in
        # camelCase, but #988 read `selected_entity_id`, so reconcile NEVER
        # recovered the selection — it healed facts and left the selection
        # wherever the event stream had last put it. That defeats reconcile on
        # the one path it exists for: a selection event missed during a
        # reconnect would never be repaired, and "what is this?" would answer
        # confidently about the wrong entity.
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={
                "id": 12,
                "facts": cone_facts(3),
                "selectedEntityId": "730044",
                "selectedFactId": "5001",
            }
        )

        await tracker.reconcile(rest, "jwt")

        assert tracker.selected_entity_uid == "730044"
        assert tracker.selected_fact_uid == "5001"

    async def test_unwrapped_environment_body_is_tolerated(self, tracker):
        # Portal returns the service result directly on this route rather than
        # under an `environment` key.
        rest = MagicMock()
        rest.get = AsyncMock(
            return_value={"id": 12, "facts": cone_facts(3), "selected_entity_id": "999"}
        )

        await tracker.reconcile(rest, "jwt")

        assert tracker.fact_uids == {"1", "2", "3"}
        assert tracker.selected_entity_uid == "999"

    async def test_reconcile_carries_the_caller_credential(self, tracker):
        rest = MagicMock()
        rest.get = AsyncMock(return_value={"facts": []})

        await tracker.reconcile(rest, "jwt-abc")

        assert rest.get.call_args.args == ("/environment/retrieve", "jwt-abc")


@pytest.mark.asyncio
class TestChangeLogBounds:
    async def test_the_change_log_does_not_grow_without_bound(self, tracker):
        from src.environment.tracker import MAX_CHANGES

        for _ in range(MAX_CHANGES + 50):
            await tracker._on_fact_updated(wrapped({}))

        assert len(tracker._changes) == MAX_CHANGES


@pytest.mark.asyncio
class TestLiteralDiffs:
    """#995: the diff carries the facts, not a count of them."""

    async def test_a_load_enumerates_what_arrived(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(3)}))

        rendered = tracker.diff_since(start).render()

        # The rows themselves, with names AND uids — the agent needs the name
        # to reason and the uid to act.
        assert "kind 0 (900000)" in rendered
        assert "is a specialization of (1146)" in rendered
        assert "physical object (730044)" in rendered
        # The characterization survives as a label, above the rows not instead.
        assert "subtypes of 'physical object'" in rendered

    async def test_an_unload_can_still_name_what_left(self, tracker):
        # The reason the tracker holds bodies at all: unload events carry only
        # uids, so a diff with nothing stored could never say what went.
        await tracker._on_loaded(wrapped({"facts": cone_facts(2)}))
        marker = tracker.checkpoint()
        await tracker._on_unloaded(wrapped({"factUids": ["1", "2"]}))

        rendered = tracker.diff_since(marker).render()

        assert "2 facts were unloaded" in rendered
        assert "kind 0 (900000)" in rendered

    async def test_load_then_unload_in_one_window_nets_out(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(2)}))
        await tracker._on_unloaded(wrapped({"factUids": ["1", "2"]}))

        diff = tracker.diff_since(start)

        # The load resolves against what is CURRENTLY loaded, so a fact that
        # arrived and left inside the window drops out. Net answer: not there.
        assert diff.facts_loaded == 0
        assert diff.facts_unloaded == 2

    async def test_whole_contents_render_for_conversation_start(self, tracker):
        await tracker._on_loaded(wrapped({"facts": cone_facts(2)}))

        rendered = tracker.render_contents()

        assert "2 facts are loaded" in rendered
        assert "kind 1 (900001)" in rendered

    async def test_an_empty_environment_says_so(self, tracker):
        assert "empty" in tracker.render_contents()


@pytest.mark.asyncio
class TestOrigin:
    """#995: the agent must not report its own changes as the user's."""

    async def test_an_agent_load_is_attributed_to_the_agent(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_loaded(
            wrapped({"facts": cone_facts(2), "origin": "agent"})
        )

        assert tracker.diff_since(start).render().startswith("You loaded")

    async def test_a_user_load_is_attributed_to_the_user(self, tracker):
        # Portal stamps "user" on every change made through Viewfinder's
        # socket, as it stamps "agent" on the agent's REST routes.
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(2), "origin": "user"}))

        assert tracker.diff_since(start).render().startswith("The user loaded 2 facts")

    async def test_a_load_without_an_origin_is_attributed_to_no_one(self, tracker):
        # An absent origin is unknown, never the user: a reconcile repair, an
        # eviction after a deletion. #995 first read absence as the user, which
        # was only ever true because Viewfinder sent nothing.
        start = tracker.checkpoint()
        await tracker._on_loaded(wrapped({"facts": cone_facts(2)}))

        rendered = tracker.diff_since(start).render()
        assert rendered.startswith("2 facts (subtypes of 'physical object') were loaded")
        assert "by whom is not recorded" in rendered
        assert "The user" not in rendered and "You " not in rendered

    async def test_a_user_selection_is_attributed_to_the_user(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_entity_selected(wrapped({"uid": "730044", "origin": "user"}))

        assert "The user selected entity 730044." in tracker.diff_since(start).render()

    async def test_an_unattributed_selection_names_no_one(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_entity_selected(wrapped({"uid": "730044"}))

        rendered = tracker.diff_since(start).render()
        assert "Entity 730044 was selected, by whom is not recorded." in rendered

    async def test_selection_carries_its_origin(self, tracker):
        start = tracker.checkpoint()
        await tracker._on_entity_selected(
            wrapped({"entityUid": "730044", "origin": "agent"})
        )

        diff = tracker.diff_since(start)
        assert diff.selected_entity_by_agent
        assert "You selected entity 730044" in diff.render()

    async def test_reconcile_attributes_a_healed_gap_to_nobody(self, tracker):
        # A reconcile repairs a hole in the event stream. Nobody caused it at
        # that moment, and guessing would put words in the user's mouth.
        rest = MagicMock()
        rest.get = AsyncMock(return_value={"id": 12, "facts": cone_facts(2)})

        marker = tracker.checkpoint()
        await tracker.reconcile(rest, "jwt")

        rendered = tracker.diff_since(marker).render()
        assert "by whom is not recorded" in rendered
        assert "The user loaded" not in rendered and "You loaded" not in rendered
