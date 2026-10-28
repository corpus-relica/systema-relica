"""The placer (#1427): the questions are place-eval's, the spine is the request's, and the
status rules are place-eval's triage at the chosen cut-off."""

import asyncio
import json
import os
import time

import pytest

from src.services.placer import questions as Q
from src.services.placer.place import place
from src.services.placer.run import placement_of, place_concepts
from src.services.placer.taxonomy import Taxonomy
from src.services.resolver.judge import JudgeError

HERE = os.path.dirname(__file__)
SPINE = json.load(open(os.path.join(HERE, "fixtures", "placer_spine.json")))["spine"]
GOLDEN = json.load(open(os.path.join(HERE, "fixtures", "placer_questions.json")))


class TruthJudge:
    """Answers as if the concept's parent were `parent`: anything on its chain is broader,
    `same` is the concept itself, everything else is unrelated."""

    def __init__(self, tax, parent, same=None, confidence=0.95, category="physical object"):
        self.chain = {parent} | {tax.get(a)["name"] for a in tax.ancestors(tax.by_name(parent))}
        self.parent, self.same, self.confidence, self.category = parent, same, confidence, category
        self.requests = 0

    def name_of(self, key):
        return key.split(" [")[0].split(" (")[0]

    def ask(self, state, questions):
        self.requests += 1
        out = {}
        for qid, q in questions.items():
            crit = q.get("criteria", {})
            if q["type"] == "noul":
                name = q["instructions"]["candidate"]["name"]
                out[qid] = {"noul": 0.95 if name in self.chain else 0.05}
            elif qid == "category":
                p = {k: (0.95 if k == self.category else 0.05 / (len(crit) - 1)) for k in crit}
                out[qid] = {"choice": self.category, "probabilities": p, "confidence": 0.95}
            elif set(crit) == set(Q.RELATIONS):
                name = q["instructions"]["candidate"]["name"]
                pick = "same" if name == self.same else "broader" if name in self.chain else "unrelated"
                out[qid] = {"choice": pick, "probabilities": {k: 0.9 if k == pick else 0.025 for k in crit},
                            "confidence": 0.9}
            else:
                keys = [k for k in crit if k != Q.NONE]
                pick = next((k for k in keys if self.name_of(k) == self.parent), None) or \
                    next((k for k in keys if self.name_of(k) in self.chain), Q.NONE)
                p = {k: (0.9 if k == pick else 0.1 / len(crit)) for k in crit}
                out[qid] = {"choice": pick, "probabilities": p, "confidence": self.confidence}
        return out


def taxonomy():
    tax = Taxonomy.from_rows(SPINE)
    tax.by_name = lambda name: next(k["uid"] for k in tax.kinds.values() if k["name"] == name)
    return tax


def test_the_questions_are_place_eval_s_byte_for_byte():
    tax = Taxonomy.from_rows(SPINE)
    g = tax.get
    mine = {
        "state": Q.state_of("flashlight", "a small portable electric lamp"),
        "category": Q.category_question,
        "step": Q.step_question(tax, g(103), {k["name"]: Q.describe(tax, k) for k in tax.children_of(103)}),
        "isa": Q.isa_question(tax, g(103)),
        "relation": Q.relation_question(tax, g(107)),
        "runoff": Q.runoff_question({k["name"]: Q.describe(tax, k, True) for k in [g(103), g(102)]}),
        "family": Q.family_fit_question({k["name"]: Q.describe_family(tax, k) for k in [g(103), g(104)]}),
        "T": Q.T,
    }
    # same keys in the same order, same text: a cache key or a judge sees no difference
    assert json.dumps(mine, ensure_ascii=False) == json.dumps(GOLDEN, ensure_ascii=False)


def test_the_spine_keeps_the_rows_order_and_every_definition():
    tax = Taxonomy.from_rows(SPINE)
    assert [c["name"] for c in tax.children_of(103)] == ["oil lamp", "electric lamp", "lantern"]
    lantern = tax.get(108)
    assert lantern["parents"] == [103, 106]
    assert lantern["defs"] == [{"parent": 106, "text": "that is hung in a room"}]
    assert tax.category(108) == "physical object"


def test_it_places_a_concept_under_its_parent():
    tax = taxonomy()
    r = place(tax, TruthJudge(tax, "lamp"), "flashlight", "a small portable electric lamp", [103, 107, 102])
    assert r["proposal"]["name"] == "lamp"
    p = placement_of(r, 0.9, "used")
    assert p["status"] == "confident"
    assert p["candidates"][0]["uid"] == 103 and len(p["candidates"]) <= 5
    assert p["category"] == {"name": "physical object", "probability": 0.95}


def test_below_the_cut_off_it_is_review():
    tax = taxonomy()
    r = place(tax, TruthJudge(tax, "lamp", confidence=0.85), "flashlight", "a lamp", [103])
    assert placement_of(r, 0.9, "used")["status"] == "review"


def test_never_confident_without_meaning_search():
    tax = taxonomy()
    r = place(tax, TruthJudge(tax, "lamp"), "flashlight", "a lamp", [103])
    assert placement_of(r, 0.9, "unavailable")["status"] == "review"


def test_a_kind_it_may_already_be_is_review_with_exists_as():
    tax = taxonomy()
    r = place(tax, TruthJudge(tax, "lamp", same="lantern"), "lantern", "a lamp in a case", [108, 103])
    p = placement_of(r, 0.9, "used")
    assert p["status"] == "review"
    assert p["existsAs"][0]["uid"] == 108


def test_a_nearest_kind_outside_the_spine_is_ignored():
    tax = taxonomy()
    r = place(tax, TruthJudge(tax, "lamp"), "flashlight", "a lamp", [999999, 103])
    assert 999999 not in r["hits"]


@pytest.mark.asyncio
async def test_a_concept_that_fails_is_review_and_the_others_still_answer():
    tax = taxonomy()

    def factory(deadline):
        return TruthJudge(tax, "lamp")

    class Broken:
        def ask(self, state, questions):
            raise JudgeError("provider_error", "HTTP 500")

    calls = []

    def mixed(deadline):
        calls.append(deadline)
        return Broken() if len(calls) == 1 else factory(deadline)

    concepts = [{"term": "x", "definition": "a lamp", "found": [103], "retrieval": {"vectors": "used"}},
                {"term": "flashlight", "definition": "a lamp", "found": [103], "retrieval": {"vectors": "used"}}]
    # concurrency 1 keeps the order of judge builds
    out = await place_concepts(mixed, concepts, SPINE, 0.9, concept_seconds=5, call_seconds=10, concurrency=1)
    assert out[0]["status"] == "review" and out[0]["failed"] == "HTTP 500"
    assert out[1]["status"] == "confident"


@pytest.mark.asyncio
async def test_each_call_builds_its_own_spine():
    truth = TruthJudge(taxonomy(), "lamp")
    seen = []

    class Spy:
        def ask(self, state, questions):
            seen.append(json.dumps(questions, ensure_ascii=False))
            return truth.ask(state, questions)

    concept = {"term": "flashlight", "definition": "a lamp", "found": [103], "retrieval": {"vectors": "used"}}
    await place_concepts(lambda d: Spy(), [concept], SPINE, 0.9, concept_seconds=5, call_seconds=10, concurrency=1)
    assert any('"lamp"' in q for q in seen)
    seen.clear()
    # the next call's spine has no lamps, and nothing of the last one is left
    smaller = [r for r in SPINE if r[0] not in (103, 104, 105, 108)]
    await place_concepts(lambda d: Spy(), [concept], smaller, 0.9, concept_seconds=5, call_seconds=10, concurrency=1)
    assert seen and not any('"lamp"' in q for q in seen)


@pytest.mark.asyncio
async def test_a_judge_out_of_time_ends_that_concept():
    from src.services.placer.judge import PlacementJev
    judge = PlacementJev("k", "jev-test", time.monotonic() - 1, 40)
    with pytest.raises(JudgeError, match="ran out of time"):
        judge.ask({}, {"q": {}})
    judge = PlacementJev("k", "jev-test", time.monotonic() + 60, 0)
    with pytest.raises(JudgeError, match="more than 0 judge requests"):
        judge.ask({}, {"q": {}})


def test_excluded_kinds_go_after_the_spine_is_built():
    from src.services.placer.run import spine_taxonomy
    rows = [[900, "to occur", 730000, "anything", ""], [901, "to shine", 900, "to occur", ""],
            [902, "glowing", 901, "to shine", ""], [902, "glowing", 103, "lamp", "that glows"]] + SPINE
    tax = spine_taxonomy(rows, [900])
    assert not tax.has(900) and not tax.has(901)
    assert tax.get(902)["parents"] == [103]
    # 902 was first seen in a left-out row, and keeps its place among lamp's subtypes
    assert [c["uid"] for c in tax.children_of(103)][0] == 902
