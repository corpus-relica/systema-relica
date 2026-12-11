"""The importer's tools (#1273): what the model is shown, and the two rules
that are code: UIDs only from this run's searches or the menu, and existing
things only as resolve answers them (#1310)."""

import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from src.services.importer.tools import MAX_SCRIPT_STEPS, ImportRun, build_tools
from src.transport.portal_rest import PortalRestClient

CORPUS = "1000006985"

METHODS = [
    {"name": "create", "kindUid": "730000", "kindName": "anything", "wiringType": "static",
     "params": [{"name": "name", "type": "string"}, {"name": "kindUid", "type": "number"},
                {"name": "description", "type": "string"}], "description": "Make an individual."},
    {"name": "say", "kindUid": "193469", "kindName": "communication", "wiringType": "instance",
     "params": [{"name": "speakerUid", "type": "uid"}, {"name": "text", "type": "string"},
                {"name": "listenerUid", "type": "uid"}]},
    {"name": "setDate", "kindUid": "193671", "kindName": "occurrence", "wiringType": "instance",
     "params": [{"name": "year", "type": "number"}, {"name": "month", "type": "number"}, {"name": "day", "type": "number"}]},
]

MAN = {"uid": "990007", "name": "man", "nature": "kind", "category": "physical-object",
       "parents": [{"uid": "990010", "name": "person", "via": "1146"}], "definition": "a male person"}
TRINITY_HERE = {"uid": "1000001", "name": "Trinity", "nature": "individual", "parents": [{"uid": "990013", "name": "woman", "via": "1225"}]}
TRINITY_THERE = {"uid": "2000002", "name": "Trinity", "nature": "individual", "parents": [{"uid": "990013", "name": "woman", "via": "1225"}]}


def card(uid, name, kinds=("woman",)):
    return {"uid": uid, "name": name, "probability": 0.5,
            "card": {"uid": uid, "names": [name], "kinds": list(kinds), "kindChain": [list(kinds)],
                     "definition": f"{name}, described", "collection": "resolve lab"}}


ANSWERS = {
    "Trinity": {"mention": "Trinity", "verdict": "matched", "uid": "2000002", "probability": 0.97,
                "candidates": [card("2000002", "Trinity"), card("1000001", "Trinity")], "retrieval": {"vectors": "used"}},
    "the One": {"mention": "the One", "verdict": "ambiguous",
                "candidates": [card("3000003", "Neo", ["man"]), card("3000004", "Oracle")], "retrieval": {"vectors": "used"}},
    "Dozer": {"mention": "Dozer", "verdict": "probably-new", "probability": 0.9,
              "candidates": [card("4000004", "Dozer's dog", ["dog"])], "retrieval": {"vectors": "used"}},
}
JEV = {"model": "jev-1.13.0", "cutoff": 0.75, "calibrated": True, "available": True}


class FakePortal:
    def __init__(self):
        self.searches = []
        self.dry_runs = []
        self.resolves = []
        self.judge = JEV

    def __call__(self, request):
        url = urlparse(str(request.url))
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/method/all":
            return httpx.Response(200, json={"success": True, "data": {"methods": METHODS}})
        if url.path == "/generalSearch/hybrid":
            self.searches.append(query)
            filt = json.loads(query.get("filter", "null") or "null")
            if filt and filt["type"] == "individuals-of":
                hits = [TRINITY_HERE] if query.get("collectionUID") == str(CORPUS) else [TRINITY_HERE, TRINITY_THERE]
            else:
                hits = [MAN]
            return httpx.Response(200, json={"hits": hits})
        if url.path == "/generalSearch/resolve":
            body = json.loads(request.content)
            self.resolves.append(body)
            answers = [ANSWERS[m["mention"]] for m in body["mentions"]]
            if not self.judge["available"]:
                answers = [{**a, "verdict": "ambiguous"} for a in answers]
            return httpx.Response(200, json={"success": True, "data": {"answers": answers, "judge": self.judge}})
        if url.path == "/method/dry-run-script":
            self.dry_runs.append(json.loads(request.content))
            return httpx.Response(201, json={"success": True, "data": {"ok": True, "steps": [], "wouldCreate": [],
                                                                        "validation": {"valid": True, "checked": 0, "validationErrors": []}}})
        return httpx.Response(404, json={"message": "no"})


def make_run(collection=CORPUS, menu_uids=frozenset({"4761"}), source=None):
    portal = FakePortal()
    rest = PortalRestClient(base_url="http://portal.test")
    rest._client = httpx.AsyncClient(base_url="http://portal.test", transport=httpx.MockTransport(portal))

    async def token():
        return "jwt"

    run = ImportRun(rest, token, collection, menu_uids=menu_uids, source=source)
    return run, {t.name: t for t in build_tools(run)}, portal


async def call(tools, tool_name, **args):
    return await tools[tool_name].handler(None, **args)


def create(let, kind, name):
    return {"let": let, "target": kind, "method": "create", "args": {"name": name, "kindUid": kind}}


@pytest.mark.asyncio
async def test_find_kind_shows_parents_and_makes_them_usable():
    run, tools, portal = make_run()
    answer = await call(tools, "find_kind", term="man", under="730044")
    assert answer["kinds"][0]["parents"] == ["person (990010)"]
    assert {"990007", "990010"} <= run.seen
    assert json.loads(portal.searches[0]["filter"]) == {"type": "constraint", "uid": "730044"}


@pytest.mark.asyncio
async def test_a_uid_no_search_showed_is_refused():
    run, tools, _ = make_run()
    refused = await call(tools, "add_steps", steps=[create("cypher", "990007", "Cypher")])
    assert refused["added"] == 0
    assert "990007 wasn't shown" in refused["problems"][0]

    await call(tools, "find_kind", term="man")
    added = await call(tools, "add_steps", steps=[create("cypher", "990007", "Cypher")])
    assert added == {"added": 1, "from": 0, "total": 1}


@pytest.mark.asyncio
async def test_a_uid_sent_as_a_number_is_refused_and_says_how():
    # #36: UIDs are text; Archivist refuses a number where a UID goes.
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    refused = await call(tools, "add_steps", steps=[create("cypher", 990007, "Cypher")])
    assert refused["added"] == 0
    assert any('send "990007" in quotes' in p for p in refused["problems"])


@pytest.mark.asyncio
async def test_a_number_uid_names_itself_and_needs_no_search():
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    step = {"target": "#34E-1", "method": "create", "args": {"name": "x", "kindUid": "990007"}}
    assert (await call(tools, "add_steps", steps=[step]))["added"] == 1
    bad = {"target": "#3.4", "method": "create", "args": {"name": "x", "kindUid": "990007"}}
    assert (await call(tools, "add_steps", steps=[bad]))["added"] == 0


@pytest.mark.asyncio
async def test_resolve_refuses_an_under_sent_as_a_number():
    run, tools, _ = make_run()
    answer = await call(tools, "resolve", mentions=[{"mention": "Neo", "under": 990010}])
    assert 'send "990010" in quotes' in answer["error"]


@pytest.mark.asyncio
async def test_menu_uids_count_as_seen_and_numbers_are_not_uids():
    run, tools, _ = make_run(menu_uids=frozenset({"193696"}))
    step = {"let": "call", "target": "193696", "method": "create", "args": {"name": "call", "kindUid": "193696"}}
    date = {"target": "$call", "method": "setDate", "args": {"year": 1996, "month": 2, "day": 19}}
    assert (await call(tools, "add_steps", steps=[step, date]))["added"] == 2


@pytest.mark.asyncio
async def test_references_must_name_an_earlier_step():
    run, tools, _ = make_run()
    await call(tools, "find_kind", term="man")
    steps = [
        {"target": "$call", "method": "say", "args": {"speakerUid": "$cypher", "text": "Hello?"}},
        create("cypher", "990007", "Cypher"),
        create("cypher", "990007", "Cypher again"),
        {"target": "990007", "method": "fly", "args": {"x": "$$literal"}},
    ]
    problems = (await call(tools, "add_steps", steps=steps))["problems"]
    assert any("step 0: target '$call'" in p for p in problems)
    assert any("step 0: speakerUid '$cypher'" in p for p in problems)  # defined only later
    assert any("step 2: let 'cypher' is already used" in p for p in problems)
    assert any("step 3: no method named 'fly'" in p for p in problems)
    assert not any("$$literal" in p for p in problems)
    assert run.steps == []


@pytest.mark.asyncio
async def test_the_step_limit():
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    steps = [create(f"x{i}", "990007", "x") for i in range(MAX_SCRIPT_STEPS + 1)]
    problems = (await call(tools, "add_steps", steps=steps))["problems"]
    assert problems[0] == f"a script has at most {MAX_SCRIPT_STEPS} steps"


@pytest.mark.asyncio
async def test_resolve_sends_the_scene_with_its_context_and_the_document():
    run, tools, portal = make_run(source="The Matrix")
    await call(tools, "resolve", mentions=[
        {"mention": "Trinity", "under": "990010", "description": "a hacker", "passage": "Trinity runs.",
         "related": ["Morpheus"]},
        {"mention": "Dozer", "want": "nonsense"},
    ])
    sent = portal.resolves[0]["mentions"]
    assert sent[0] == {"mention": "Trinity", "want": "individual", "under": "990010",
                       "context": {"description": "a hacker", "passage": "Trinity runs.",
                                   "related": [{"name": "Morpheus"}], "source": "The Matrix"}}
    assert sent[1] == {"mention": "Dozer", "want": "individual", "context": {"source": "The Matrix"}}


@pytest.mark.asyncio
async def test_a_match_is_usable_wherever_it_lives():
    # Resolve wins over the old corpus-only rule (#1310): 2000002 is in another collection.
    run, tools, _ = make_run()
    answer = await call(tools, "resolve", mentions=[{"mention": "Trinity"}])
    assert answer["answers"] == [{"mention": "Trinity", "verdict": "matched",
                                  "use": {"uid": "2000002", "name": "Trinity"}}]
    assert "2000002" in run.seen and "1000001" not in run.seen
    assert run.resolutions[0]["verdict"] == "matched" and run.resolutions[0]["uid"] == "2000002"


@pytest.mark.asyncio
async def test_an_ambiguous_mention_is_the_models_choice_and_goes_to_the_reviewer():
    run, tools, _ = make_run()
    answer = await call(tools, "resolve", mentions=[{"mention": "the One"}])
    candidates = answer["answers"][0]["candidates"]
    assert [c["uid"] for c in candidates] == ["3000003", "3000004"]
    assert candidates[0]["kinds"] == ["man"] and candidates[0]["collection"] == "resolve lab"
    assert {"3000003", "3000004"} <= run.seen
    assert list(run.ambiguous) == ["the One"]


@pytest.mark.asyncio
async def test_a_probably_new_mention_is_made_new():
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    answer = await call(tools, "resolve", mentions=[{"mention": "Dozer"}])
    assert answer["answers"][0]["verdict"] == "probably-new"
    assert [c["uid"] for c in answer["answers"][0]["nearest"]] == ["4000004"]
    assert "4000004" not in run.seen
    step = {"target": "4000004", "method": "say", "args": {"text": "hi"}}
    assert "wasn't shown" in (await call(tools, "add_steps", steps=[step]))["problems"][0]


@pytest.mark.asyncio
async def test_without_a_judge_every_mention_is_handed_back_and_said_so():
    run, tools, portal = make_run()
    portal.judge = {"model": None, "cutoff": None, "calibrated": False, "available": False,
                    "reason": "NOUS is not connected"}
    answer = await call(tools, "resolve", mentions=[{"mention": "Trinity"}])
    assert answer["answers"][0]["verdict"] == "ambiguous"
    assert "No judge answered (NOUS is not connected)" in answer["note"]


@pytest.mark.asyncio
async def test_resolve_takes_one_to_25_mentions():
    _, tools, portal = make_run()
    assert "at least one" in (await call(tools, "resolve", mentions=[]))["error"]
    assert "At most 25" in (await call(tools, "resolve", mentions=[{"mention": "x"}] * 26))["error"]
    assert portal.resolves == []


@pytest.mark.asyncio
async def test_replace_steps_rechecks_the_whole_script():
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    await call(tools, "add_steps", steps=[create("a", "990007", "A"),
                                          {"let": "b", "target": "$a", "method": "say", "args": {"speakerUid": "$a", "text": "hi"}}])
    # Removing step 0 would leave step 1's $a undefined.
    refused = await call(tools, "replace_steps", start=0, count=1, steps=[])
    assert refused["replaced"] == 0 and "no earlier step has let 'a'" in refused["problems"][0]
    done = await call(tools, "replace_steps", start=0, count=1, steps=[create("a", "990007", "A2")])
    assert done["total"] == 2 and run.steps[0]["args"]["name"] == "A2"


@pytest.mark.asyncio
async def test_describe_method_and_show_script():
    run, tools, _ = make_run(menu_uids=frozenset({"990007"}))
    described = await call(tools, "describe_method", name="say")
    assert described["calledOn"] == ["communication (193469) instance"]
    await call(tools, "add_steps", steps=[create("a", "990007", "Trinity")])
    assert (await call(tools, "show_script"))["steps"] == ['0: a = 990007.create(name="Trinity", kindUid="990007")']


@pytest.mark.asyncio
async def test_dry_run_sends_the_script_and_the_corpus_collection():
    run, tools, portal = make_run(menu_uids=frozenset({"990007"}))
    assert (await call(tools, "dry_run"))["refused"] == "The script has no steps yet."
    await call(tools, "add_steps", steps=[create("a", "990007", "A")])
    summary = await call(tools, "dry_run")
    assert summary["ok"] is True and summary["submitCheck"]["valid"] is True
    assert portal.dry_runs[0]["collectionUid"] == CORPUS and len(portal.dry_runs[0]["steps"]) == 1
    assert run.dry_runs == 1
