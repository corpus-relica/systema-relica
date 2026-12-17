"""The always-on environment header (#989, reshaped by #995).

#989's header was deliberately tiny — selection always on, bulk contents never
injected, an agent that wanted them could call a tool. **#995 reverses that**
(ADR-027): the environment is the agent's working memory, and one it must make
a round trip to read is not one. #995 sent full contents on the first turn and
literal diffs after; the current shape sends the current contents every turn
(up to a cutoff) with a short, attributed diff alongside.

So the tests below that used to guard *smallness* now guard the opposite, and
say why. What survives unchanged is deixis — the selection is still always on,
because "what is this?" is still unanswerable without it.
"""

import pytest

from src.agent.context import MAX_INLINE_FACTS, TurnContext
from src.environment import EnvironmentTracker


def cone_facts(n, rh_name="physical object", start=1):
    return [
        {
            "fact_uid": str(start + i),
            "lh_object_uid": str(900000 + i),
            "rel_type_uid": "1146",
            "rel_type_name": "is a specialization of",
            "rh_object_uid": "730044",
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
        await tracker._on_entity_selected({"payload": {"entityUid": "730044"}})

        header = TurnContext(tracker).header()

        assert "730044" in header
        assert '"this" refers to' in header

    async def test_no_selection_says_so_explicitly(self, tracker):
        # Left unsaid, an agent asked "what is this?" would be free to invent a
        # referent — the same class of failure as an invented UID.
        assert "Selected entity: none" in TurnContext(tracker).header()

    async def test_a_selected_fact_appears_when_there_is_one(self, tracker):
        await tracker._on_fact_selected({"payload": {"factUid": "5001"}})
        assert "Selected fact: 5001" in TurnContext(tracker).header()

    async def test_no_selected_fact_line_when_none(self, tracker):
        # Omitted rather than padded with "none" — every line is spent on every
        # turn, and an absent fact selection is the overwhelmingly common case.
        assert "Selected fact" not in TurnContext(tracker).header()


@pytest.mark.asyncio
class TestTheBaseline:
    """#995: the first turn of a conversation carries the whole environment."""

    async def test_the_first_turn_carries_the_contents(self, tracker):
        await tracker._on_loaded({"payload": {"facts": cone_facts(3)}})

        header = TurnContext(tracker).header()

        assert "Your working memory" in header
        assert "3 facts are loaded" in header
        # Literally, with UIDs — this is the reversal. #989 asserted these
        # were absent.
        assert "900000" in header

    async def test_an_empty_environment_says_so_rather_than_going_silent(
        self, tracker
    ):
        header = TurnContext(tracker).header()
        assert "empty" in header

    async def test_the_baseline_is_state_not_a_change(self, tracker):
        # A conversation starting after facts were already loaded must not
        # claim the user just loaded them — it reports what IS loaded, not what
        # moved. The distinction matters because the agent narrates changes.
        await tracker._on_loaded({"payload": {"facts": cone_facts(50)}})

        header = TurnContext(tracker).header()

        assert "loaded 50 facts" not in header  # not phrased as an event
        assert "50 facts are loaded" in header
        assert "Environment: 50 facts loaded" in header

    async def test_the_current_contents_are_sent_every_turn(self, tracker):
        # Reverses #995's "contents once, then diffs". From diffs the model has
        # to replay every change since the baseline to know what is loaded,
        # which it does unreliably over a long conversation; shown the current
        # contents it just reads them. Earlier copies are cut to one line by
        # the shortening hook, so only the latest is in view.
        turn = TurnContext(tracker)
        await tracker._on_loaded({"payload": {"facts": cone_facts(3)}})

        first = turn.header()
        await tracker._on_unloaded({"payload": {"factUids": ["1"]}})
        second = turn.header()

        assert "Your working memory" in first
        assert "Your working memory" in second
        assert "2 facts are loaded" in second
        # The unloaded fact is gone from the current contents (the diff above
        # them still says it was unloaded, and by whom).
        contents = second.split("## Your working memory")[1]
        assert "[fact 1]" in first and "[fact 1]" not in contents
        assert "1 facts were unloaded" in second

    async def test_the_first_turn_has_no_what_changed_section(self, tracker):
        # There is no "since the user's last message" on the first turn.
        await tracker._on_loaded({"payload": {"facts": cone_facts(3)}})
        turn = TurnContext(tracker)

        first = turn.header()
        second = turn.header()

        assert "What changed" not in first
        assert "What changed" in second


@pytest.mark.asyncio
class TestChangeReporting:
    async def test_a_cone_load_is_reported_literally(self, tracker):
        # #989 asserted "900000" was absent here — no individual facts
        # enumerated. #995 requires exactly the opposite: the agent has to be
        # able to reason over what it just loaded. Past the inline cutoff the
        # contents are not shown, so the diff is where the rows are.
        turn = TurnContext(tracker)
        turn.header()  # consume the baseline

        await tracker._on_loaded({"payload": {"facts": cone_facts(312)}})
        header = turn.header()

        assert "312 facts" in header
        assert "subtypes of 'physical object'" in header  # label survives
        assert "900000" in header  # rows do too

    async def test_a_small_change_is_named_not_listed_twice(self, tracker):
        # Under the cutoff the rows are already in the current contents; the
        # diff only has to say who did what, and what it was about.
        turn = TurnContext(tracker)
        turn.header()

        await tracker._on_loaded(
            {"payload": {"facts": cone_facts(2), "origin": "agent"}}
        )
        header = turn.header()

        changed = header.split("## What changed")[1].split("## Your working memory")[0]
        assert "You loaded 2 facts" in changed
        assert "about" in changed and "(900000)" in changed
        assert "[fact 1]" not in changed  # no row listing here
        assert header.count("[fact 1]") == 1  # only in the contents

    async def test_nothing_changed_is_stated_rather_than_omitted(self, tracker):
        # Silence would leave the agent guessing whether it simply was not
        # told, and "did anything change?" is asked directly.
        turn = TurnContext(tracker)
        turn.header()

        assert "No changes to the environment." in turn.header()

    async def test_a_change_is_reported_once_not_on_every_later_turn(
        self, tracker
    ):
        turn = TurnContext(tracker)
        turn.header()
        await tracker._on_loaded({"payload": {"facts": cone_facts(8)}})

        first = turn.header()
        second = turn.header()

        assert "8 facts (subtypes of 'physical object') were loaded" in first
        # The checkpoint advances after reading; otherwise the agent would
        # announce the same cone load for the rest of the conversation.
        assert "8 facts (subtypes of 'physical object') were loaded" not in second
        assert "No changes" in second

    async def test_changes_after_a_turn_are_reported_on_the_next(self, tracker):
        turn = TurnContext(tracker)
        turn.header()

        await tracker._on_loaded({"payload": {"facts": cone_facts(3)}})

        assert "3 facts (subtypes of 'physical object') were loaded" in turn.header()

    async def test_the_agents_own_changes_are_attributed_to_it(self, tracker):
        # Acceptance criterion: the agent must not report its own loads back as
        # though the user had made them. It can only avoid that if the header
        # tells it which were its.
        turn = TurnContext(tracker)
        turn.header()

        await tracker._on_loaded(
            {"payload": {"facts": cone_facts(2), "origin": "agent"}}
        )

        assert "You loaded 2 facts" in turn.header()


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

    async def test_the_header_grows_with_the_environment_up_to_the_cutoff(
        self, tracker
    ):
        # #989 asserted the inverse — under 400 characters, six lines, never
        # growing. #995 made the environment working memory, so the contents
        # are in the header: it grows with what is loaded.
        await tracker._on_loaded({"payload": {"facts": cone_facts(MAX_INLINE_FACTS)}})

        header = TurnContext(tracker).header(FakeScope())

        assert len(header.splitlines()) > MAX_INLINE_FACTS

    async def test_past_the_cutoff_the_header_points_to_the_tool(self, tracker):
        # Now that the contents are sent every turn, their size is paid every
        # turn. Past the cutoff (a cone load, typically) the count is stated
        # and the model reads the contents on demand. Loading is still not
        # capped — only what is written out in every message.
        await tracker._on_loaded({"payload": {"facts": cone_facts(1000)}})
        await tracker._on_entity_selected({"payload": {"entityUid": "730044"}})

        header = TurnContext(tracker).header(FakeScope())

        assert "1000 facts are loaded, too many to list here" in header
        assert "get_environment_facts" in header
        assert len(header.splitlines()) < 20

    async def test_the_selection_lines_stay_at_the_top(self, tracker):
        # Deixis is unchanged and still leads: whatever else the header
        # carries, "what is this?" must be answerable from its first lines.
        await tracker._on_loaded({"payload": {"facts": cone_facts(500)}})
        await tracker._on_entity_selected({"payload": {"entityUid": "730044"}})

        head = TurnContext(tracker).header().splitlines()[:4]

        assert any('"this" refers to' in line for line in head)
