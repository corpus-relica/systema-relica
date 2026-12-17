"""The document importer's run (#1273), with a scripted model and a fake
Portal: no API key, no services."""

import json
from typing import Any, List
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from src.services.importer.importer import DocumentImporter
from src.services.importer.menu import MENU_METHODS, MenuError
from src.transport.portal_rest import PortalRestClient

CORPUS = "1000006985"


class ScriptedModel(BaseChatModel):
    """Answers with the next scripted message; a callable gets the messages so
    far (to read tool results)."""

    script: List[Any]
    calls: int = 0
    seen: List[Any] = []

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools, **kwargs):
        return self

    def _next(self, messages):
        self.seen = list(messages)
        step = self.script[min(self.calls, len(self.script) - 1)]
        self.calls += 1
        return step(messages) if callable(step) else step

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        return ChatResult(generations=[ChatGeneration(message=self._next(messages))])

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        return self._generate(messages)


def use(*calls):
    """An AI message calling tools: use(("find_kind", {"term": "man"}), …)."""
    return AIMessage(content="", tool_calls=[
        {"name": name, "args": args, "id": f"call-{name}-{i}"} for i, (name, args) in enumerate(calls)])


MAN = {"uid": "990007", "name": "man", "nature": "kind", "category": "physical-object",
       "parents": [{"uid": "990010", "name": "person", "via": "1146"}]}


class FakePortal:
    def __init__(self, methods=MENU_METHODS, search_fails=False):
        self.methods = methods
        self.search_fails = search_fails
        self.dry_runs = []

    def __call__(self, request):
        url = urlparse(str(request.url))
        if url.path == "/method/all":
            rows = [{"name": n, "kindUid": "730000", "kindName": "anything", "params": [
                {"name": "name", "type": "string"}, {"name": "kindUid", "type": "number"}]} for n in self.methods]
            return httpx.Response(200, json={"success": True, "data": {"methods": rows}})
        if url.path == "/generalSearch/hybrid":
            if self.search_fails:
                return httpx.Response(500, json={"message": "search is down"})
            return httpx.Response(200, json={"hits": [MAN]})
        if url.path == "/method/dry-run-script":
            steps = json.loads(request.content)["steps"]
            self.dry_runs.append(steps)
            facts = [{"fact_uid": str(100 + i)} for i in range(len(steps))]
            return httpx.Response(201, json={"success": True, "data": {
                "ok": True, "steps": [{"index": i, "wouldCreate": [f]} for i, f in enumerate(facts)],
                "wouldCreate": facts, "wouldDelete": [],
                "validation": {"valid": True, "checked": len(facts), "validationErrors": []}}})
        return httpx.Response(404, json={"message": "no route"})


def importer(model, portal=None, **kw):
    portal = portal or FakePortal()
    rest = PortalRestClient(base_url="http://portal.test")
    rest._client = httpx.AsyncClient(base_url="http://portal.test", transport=httpx.MockTransport(portal))

    async def token():
        return "jwt"

    return DocumentImporter(rest, token, CORPUS, model=model, model_name="scripted", cache_control=None, **kw), portal


def create(let, name):
    return {"let": let, "target": "990007", "method": "create", "args": {"name": name, "kindUid": "990007"}}


@pytest.mark.asyncio
async def test_a_run_finds_a_kind_builds_the_script_and_dry_runs_it():
    model = ScriptedModel(script=[
        use(("find_kind", {"term": "man"})),
        use(("add_steps", {"steps": [create("cypher", "Cypher")]})),
        use(("dry_run", {})),
        AIMessage(content="Made one man. Left nothing out."),
    ])
    imp, portal = importer(model)
    result = await imp.run("INT. OFFICE - DAY\nA MAN sits.", title="a scene")

    assert result["steps"] == [create("cypher", "Cypher")]
    assert result["dryRun"]["ok"] is True and result["dryRun"]["submitCheck"]["valid"] is True
    assert result["notes"] == "Made one man. Left nothing out."
    assert result["stopped"] == "finished"
    assert result["ambiguous"] == {} and result["resolutions"] == []
    assert [t["tool"] for t in result["trace"]] == ["find_kind", "add_steps", "dry_run"]
    # The script was dry-run as it ends, so no second run.
    assert result["dryRuns"] == 1 and len(portal.dry_runs) == 1
    # The menu and the rules went in the system prompt, the document in the user message.
    system, user = model.seen[0], model.seen[1]
    assert "- createOccurrence(" in system.content and "Never make a kind" in system.content
    assert "<document>\nINT. OFFICE - DAY\nA MAN sits.\n</document>" in user.content


@pytest.mark.asyncio
async def test_a_guessed_uid_is_answered_to_the_model_as_a_problem():
    model = ScriptedModel(script=[
        use(("add_steps", {"steps": [create("cypher", "Cypher")]})),
        AIMessage(content="done"),
    ])
    imp, portal = importer(model)
    result = await imp.run("x")
    assert result["steps"] == [] and result["dryRun"] is None and portal.dry_runs == []
    tool_answer = json.loads(model.seen[-1].content)
    assert "990007 wasn't shown" in tool_answer["problems"][0]


@pytest.mark.asyncio
async def test_whatever_stops_the_agent_the_script_is_dry_run_as_it_stands():
    model = ScriptedModel(script=[
        use(("find_kind", {"term": "man"})),
        use(("add_steps", {"steps": [create("a", "A")]})),
        use(("find_kind", {"term": "man"})),  # repeated until the step limit
    ])
    imp, portal = importer(model, recursion_limit=8)
    result = await imp.run("x")
    assert result["stopped"] == "step limit (8)"
    assert result["dryRuns"] == 1 and portal.dry_runs == [[create("a", "A")]]
    assert result["dryRun"]["ok"] is True


@pytest.mark.asyncio
async def test_tools_called_together_change_the_script_in_order():
    model = ScriptedModel(script=[
        use(("find_kind", {"term": "man"})),
        use(("add_steps", {"steps": [create("a", "A")]}),
            ("add_steps", {"steps": [create("b", "B")]}),
            ("add_steps", {"steps": [create("c", "C")]})),
        AIMessage(content="done"),
    ])
    imp, _ = importer(model)
    result = await imp.run("x")
    assert [s["let"] for s in result["steps"]] == ["a", "b", "c"]


@pytest.mark.asyncio
async def test_a_failed_search_is_told_to_the_model_not_raised():
    model = ScriptedModel(script=[use(("find_kind", {"term": "man"})), AIMessage(content="search failed")])
    imp, _ = importer(model, portal=FakePortal(search_fails=True))
    result = await imp.run("x")
    assert result["stopped"] == "finished"
    assert "find_kind failed" in json.loads(model.seen[-1].content)["error"]


@pytest.mark.asyncio
async def test_a_graph_without_the_menu_methods_is_refused_before_any_model_call():
    model = ScriptedModel(script=[AIMessage(content="never")])
    imp, _ = importer(model, portal=FakePortal(methods=[m for m in MENU_METHODS if m != "show"]))
    with pytest.raises(MenuError):
        await imp.run("x")
    assert model.calls == 0


def test_the_menu_shows_the_kinds_its_methods_are_called_on():
    from src.services.importer.menu import build_menu
    rows = [{"name": n, "kindUid": "193671", "kindName": "occurrence", "params": []} for n in MENU_METHODS if n != "show"]
    rows.append({"name": "show", "kindUid": "70449", "kindName": "visual display unit", "params": [{"name": "text"}]})
    text, shown = build_menu(rows)
    assert "- show(text), called on visual display unit (70449)." in text
    assert {"70449", "193671", "4761"} <= shown
