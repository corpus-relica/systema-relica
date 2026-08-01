"""The always-on environment header (#989).

Criterion 3 (deixis) and criterion 4 (report what changed after a cone load)
both land here. The header is prepended to every turn, so the tests that matter
are the ones about what it says, what it refuses to repeat, and how big it is.
"""

import pytest

from src.agent.context import TurnContext
from src.environment import EnvironmentTracker


def cone_facts(n, rh_name="physical object", start=1):
    return [
        {
            "fact_uid": start + i,
            "lh_object_uid": 900000 + i,
            "rel_type_uid": 1146,
            "rel_type_name": "is a specialization of",
            "rh_object_uid": 730044,
            "rh_object_name": rh_name,
        }
        for i in range(n)
    ]


class FakeScope:
    def __init__(self, n=36):
        self.visible_collections = list(range(n))


@pytest.fixture
def tracker():
    return EnvironmentTracker(environment_id="12")


@pytest.mark.asyncio
class TestSelection:
    async def test_the_selected_entity_is_named_as_the_referent_of_this(
        self, tracker
    ):
        # Criterion 3: the agent must be able to answer "what is this?" without
        # the user restating what they are already pointing at.
        await tracker._on_entity_selected({"payload": {"entityUid": 730044}})

        header = TurnContext(tracker).header()

        assert "730044" in header
        assert '"this" refers to' in header

    async def test_no_selection_says_so_explicitly(self, tracker):
        # Left unsaid, an agent asked "what is this?" would be free to invent a
        # referent — the same class of failure as an invented UID.
        assert "Selected entity: none" in TurnContext(tracker).header()

    async def test_a_selected_fact_appears_when_there_is_one(self, tracker):
        await tracker._on_fact_selected({"payload": {"factUid": 5001}})
        assert "Selected fact: 5001" in TurnContext(tracker).header()

    async def test_no_selected_fact_line_when_none(self, tracker):
        # Omitted rather than padded with "none" — every line is spent on every
        # turn, and an absent fact selection is the overwhelmingly common case.
        assert "Selected fact" not in TurnContext(tracker).header()


@pytest.mark.asyncio
class TestChangeReporting:
    async def test_a_cone_load_is_reported_summarized(self, tracker):
        # Criterion 4, and the reason diffs are summarized: 312 rows in the
        # header would crowd out everything else.
        turn = TurnContext(tracker)
        await tracker._on_loaded({"payload": {"facts": cone_facts(312)}})

        header = turn.header()

        assert "+312 facts (subtypes of 'physical object')" in header
        assert "900000" not in header  # no individual facts enumerated

    async def test_nothing_changed_is_stated_rather_than_omitted(self, tracker):
        # Silence would leave the agent guessing whether it simply was not
        # told, and "did anything change?" is asked directly.
        assert "No changes to the environment." in TurnContext(tracker).header()

    async def test_a_change_is_reported_once_not_on_every_later_turn(
        self, tracker
    ):
        turn = TurnContext(tracker)
        await tracker._on_loaded({"payload": {"facts": cone_facts(8)}})

        first = turn.header()
        second = turn.header()

        assert "+8 facts" in first
        # The checkpoint advances after reading; otherwise the agent would
        # announce the same cone load for the rest of the conversation.
        assert "+8 facts" not in second
        assert "No changes" in second

    async def test_changes_after_a_turn_are_reported_on_the_next(self, tracker):
        turn = TurnContext(tracker)
        turn.header()

        await tracker._on_loaded({"payload": {"facts": cone_facts(3)}})

        assert "+3 facts" in turn.header()

    async def test_a_context_opened_mid_session_does_not_replay_history(
        self, tracker
    ):
        # A conversation starting after facts were already loaded should report
        # no changes, not claim the user just loaded everything.
        await tracker._on_loaded({"payload": {"facts": cone_facts(50)}})

        header = TurnContext(tracker).header()

        assert "No changes" in header
        # The size still gets through, on its own line — "nothing changed" and
        # "nothing is loaded" are very different states.
        assert "Environment: 50 facts loaded" in header


@pytest.mark.asyncio
class TestSizeAndScope:
    async def test_environment_size_is_reported(self, tracker):
        await tracker._on_loaded({"payload": {"facts": cone_facts(42)}})
        assert "Environment: 42 facts loaded" in TurnContext(tracker).header()

    async def test_collection_scope_is_reported_when_known(self, tracker):
        header = TurnContext(tracker).header(FakeScope(36))
        assert "Collections you can see: 36" in header

    async def test_scope_line_is_omitted_without_a_scope(self, tracker):
        assert "Collections you can see" not in TurnContext(tracker).header()

    async def test_the_header_stays_small_with_a_large_environment(self, tracker):
        # The whole justification for fetching bulk facts by tool instead of
        # injecting them: this must not grow with the environment.
        await tracker._on_loaded({"payload": {"facts": cone_facts(1000)}})
        await tracker._on_entity_selected({"payload": {"entityUid": 730044}})

        header = TurnContext(tracker).header(FakeScope())

        assert len(header) < 400
        assert len(header.splitlines()) <= 6
