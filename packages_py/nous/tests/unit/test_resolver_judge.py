"""Resolve's judge (#1309): the cards' text, the verdict rules, the judge adapters."""

import asyncio

import pytest

from src.services.resolver import cards
from src.services.resolver.judge import Decision, JudgeError, Jev, Luna, build_judge
from src.services.resolver.verdict import NEW, judge_item, judge_items, verdict_of

TRINITY = {
    "uid": "1900988493",
    "names": ["Trinity"],
    "nature": "individual",
    "category": "physical-object",
    "definition": "a hacker in Morpheus's crew",
    "collection": "resolve lab",
    "kinds": ["woman"],
    "kindChain": [["woman"], ["person"], ["organism", "social entity"]],
    "facts": ["Trinity is located in Nebuchadnezzar (with Morpheus)"],
    "signals": {
        "foundBy": ["description", "name", "neighbour"],
        "nameCloseness": 1,
        "meaningCloseness": 0.78,
        "exactName": True,
        "facts": 3,
        "linkedToRelated": 2,
    },
}
NURSE = {**TRINITY, "uid": "1900988536", "definition": "a night nurse", "facts": [], "signals": {**TRINITY["signals"], "foundBy": ["name"], "linkedToRelated": 0}}
MENTION = {
    "mention": "Trinity",
    "want": "individual",
    "under": "990010",
    "context": {"description": "a hacker who works with Morpheus", "related": [{"name": "Morpheus"}]},
}


class StubJudge:
    model = "stub"

    def __init__(self, probabilities=None, error=None, delay=0):
        self.probabilities = probabilities or {}
        self.error = error
        self.delay = delay
        self.asked = []

    async def choose(self, state, instructions, options):
        self.asked.append((state, instructions, options))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error:
            raise self.error
        return Decision(max(self.probabilities, key=self.probabilities.get), self.probabilities, 1.0)


def test_the_cards_read_as_the_lab_measured_them():
    assert cards.mention_text(MENTION) == "\n".join([
        "[mention]",
        "mention: Trinity",
        "looking_for: an individual thing (under a person)",
        "description: a hacker who works with Morpheus",
        "related: Morpheus",
    ])
    text = cards.candidate_text(TRINITY)
    assert "kind chain: woman > person > organism / social entity" in text
    assert "facts:\n  - Trinity is located in Nebuchadnezzar (with Morpheus)" in text
    assert text.endswith(
        "signals: found_by: ['description', 'name', 'neighbour']; name_closeness: 1; "
        "meaning_closeness: 0.78; exact_name: True; facts: 3; linked_to_related: 2"
    )


def test_a_relation_card_lists_its_readings_and_roles():
    text = cards.candidate_text({**TRINITY, "readings": {"role1First": ["is a part of"], "role2First": ["has as part"]}, "roles": {"role1": "part", "role2": "whole"}})
    assert "readings: role1_first: ['is a part of']; role2_first: ['has as part']" in text
    assert "roles: role1: part; role2: whole" in text


class TestVerdict:
    keys = {"candidate 1": 1, "candidate 2": 2}

    def test_matches_a_candidate_at_the_cut_off(self):
        v = verdict_of({"candidate 1": 0.8, "candidate 2": 0.1, NEW: 0.1}, self.keys, 0.75, "used")
        assert v["verdict"] == "matched" and v["uid"] == 1 and v["probability"] == 0.8
        assert {"uid": None, "probability": 0.1} in v["probabilities"]

    def test_is_ambiguous_below_it(self):
        assert verdict_of({"candidate 1": 0.6, NEW: 0.4}, self.keys, 0.75, "used")["verdict"] == "ambiguous"

    def test_is_new_only_when_meaning_search_ran(self):
        assert verdict_of({NEW: 0.9}, self.keys, 0.75, "used")["verdict"] == "probably-new"
        assert verdict_of({NEW: 0.9}, self.keys, 0.75, "skipped")["verdict"] == "probably-new"
        assert verdict_of({NEW: 0.9}, self.keys, 0.75, "unavailable")["verdict"] == "ambiguous"

    def test_never_picks_off_the_list(self):
        assert verdict_of({"candidate 9": 0.99}, self.keys, 0.75, "used")["verdict"] == "ambiguous"


@pytest.mark.asyncio
async def test_asks_one_choice_over_the_candidates_and_a_new_thing():
    judge = StubJudge({"candidate 1": 0.97, "candidate 2": 0.02, NEW: 0.01})
    j = await judge_item(judge, {"mention": MENTION, "candidates": [TRINITY, NURSE], "retrieval": {"vectors": "used"}}, 0.75)
    assert j["verdict"] == "matched" and j["uid"] == TRINITY["uid"]
    state, _, options = judge.asked[0]
    assert state.startswith("[mention]")
    assert [k for k, _ in options] == ["candidate 1", "candidate 2", NEW]


@pytest.mark.asyncio
async def test_no_candidates_is_new_unless_meaning_search_was_unavailable():
    judge = StubJudge()
    assert (await judge_item(judge, {"mention": MENTION, "candidates": [], "retrieval": {"vectors": "used"}}, 0.75))["verdict"] == "probably-new"
    assert (await judge_item(judge, {"mention": MENTION, "candidates": [], "retrieval": {"vectors": "unavailable"}}, 0.75))["verdict"] == "ambiguous"
    assert judge.asked == []


@pytest.mark.asyncio
async def test_one_failure_is_ambiguous_but_all_failing_is_raised():
    item = {"mention": MENTION, "candidates": [TRINITY], "retrieval": {"vectors": "used"}}
    failing = StubJudge(error=JudgeError("provider_error", "down"))
    with pytest.raises(JudgeError):
        await judge_items(failing, [item, item], 0.75)

    class Flaky(StubJudge):
        calls = 0

        async def choose(self, *a):
            Flaky.calls += 1
            if Flaky.calls == 1:
                raise JudgeError("provider_error", "once")
            return Decision("candidate 1", {"candidate 1": 0.9, NEW: 0.1}, 1.0)

    out = await judge_items(Flaky(), [item, item], 0.75)
    assert sorted(j["verdict"] for j in out) == ["ambiguous", "matched"]
    assert any(j.get("failed") == "once" for j in out)


def test_build_judge_needs_its_key(monkeypatch):
    from src import config
    monkeypatch.setattr(config, "JUDGE_PROVIDER", "typesafe")
    monkeypatch.delenv("TYPESAFE_API_KEY", raising=False)
    with pytest.raises(JudgeError) as e:
        build_judge()
    assert e.value.code == "not_configured"
    monkeypatch.setenv("TYPESAFE_API_KEY", "k")
    monkeypatch.setattr(config, "JUDGE_MODEL", "jev-1.13.0")
    assert isinstance(build_judge(), Jev)
    monkeypatch.setattr(config, "JUDGE_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    assert isinstance(build_judge(), Luna)


@pytest.mark.asyncio
async def test_jev_and_luna_send_the_choice_their_apis_take(monkeypatch):
    from src.services.resolver import judge as judge_module
    sent = []

    async def fake_post(url, key, body):
        sent.append((url, body))
        if "typesafe" in url:
            return {"answers": {"q": {"choice": "a", "probabilities": {"a": 0.9, "b": 0.1}, "confidence": 0.8}}}
        return {"answers": [{"type": "choice", "choice": "a", "probabilities": [{"value": "a", "probability": 0.9}, {"value": "b", "probability": 0.1}], "confidence": 0.8}]}

    monkeypatch.setattr(judge_module, "_post", fake_post)
    d = await Jev("k", "jev-1.13.0").choose("s", "i", [("a", "A"), ("b", "B")])
    assert d.probabilities == {"a": 0.9, "b": 0.1}
    assert sent[0][1]["questions"]["q"] == {"type": "choice", "instructions": "i", "criteria": {"a": "A", "b": "B"}}
    d = await Luna("k", "gpt-6-luna").choose("s", "i", [("a", "A"), ("b", "B")])
    assert d.probabilities == {"a": 0.9, "b": 0.1}
    assert sent[1][1]["questions"][0]["choices"] == [{"value": "a", "description": "A"}, {"value": "b", "description": "B"}]
