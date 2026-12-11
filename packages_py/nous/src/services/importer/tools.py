"""The importer's tools (#1273), bound to one run.

An import is an agent building a script of method calls step by step, the way
the hand-written reference (#1274) was made: find a kind and check its
parents, add steps, dry-run, fix. These tools hold that run's state: the
script so far, every UID a search has shown the model, the possible matches
it must not use, and the last dry run.

Two rules are code, not prompt:
  * Every UID in a step (a target, or an argument that takes a UID) was shown
    by a tool in this run, or is on the import menu. The model never invents
    one, and no kind is ever created: there's no tool for it.
  * Existing things come from `resolve` (#1310, superseding the corpus-only
    rule of 2026-10-08): a `matched` mention's thing is usable wherever it
    lives; an `ambiguous` one's candidates are usable, the model chooses, and
    the mention is recorded for the reviewer; a `probably-new` one's
    candidates are shown but not usable, so a new thing is made.

A step is checked when it is added (method known, `let` unique, every `$ref`
defined by an earlier step, UIDs seen, at most 500 steps), so a slip fails at
once and names the step instead of surfacing in a 20-second dry run.
"""

import asyncio
import copy
import json
import re
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set

from ...tools.registry import Tool, tool, uid_param
from ...uids import is_number_uid, is_uid, not_a_uid_message, uids_in
from ...transport.portal_rest import PortalRestClient
from .dry_run import dry_run_script, summarize

# The script runner's limit (`MAX_SCRIPT_STEPS`, websocket-contracts).
MAX_SCRIPT_STEPS = 500

ANYTHING = "730000"
SEARCH_LIMIT = 8
# Resolve takes at most 25 mentions a call (RESOLVE_MAX_MENTIONS); its judge
# answers within 22 s, under Portal's own 30 s request limit.
RESOLVE_MAX_MENTIONS = 25
RESOLVE_TIMEOUT = 45
WANTS = ("individual", "kind", "value", "relation", "any")

LET_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
REF = re.compile(r"^\$([A-Za-z_][A-Za-z0-9_]*)(?:\.[A-Za-z_][A-Za-z0-9_]*)?$")

TokenSource = Callable[[], Awaitable[str]]


class ImportRun:
    """One import's state. Never shared between runs: what one run's model
    was shown must not count as seen for another."""

    def __init__(
        self,
        rest: PortalRestClient,
        token: TokenSource,
        collection_uid: Optional[str],
        menu_uids: Set[str] = frozenset(),
        source: Optional[str] = None,
    ):
        self.rest = rest
        self.token = token
        self.collection_uid = collection_uid
        self.seen: Set[str] = set(menu_uids)
        self.steps: List[Dict[str, Any]] = []
        self.source = source
        self.possible_matches: Dict[str, List[Dict[str, Any]]] = {}
        # Every resolve answer, and the mentions it handed back, for the reviewer.
        self.resolutions: List[Dict[str, Any]] = []
        self.ambiguous: Dict[str, List[Dict[str, Any]]] = {}
        self.last_dry_run: Optional[Dict[str, Any]] = None
        self._dry_run_steps: Optional[List[Dict[str, Any]]] = None
        self.dry_runs = 0
        # Each tool call, in order, for the reviewer (and for tuning the prompt).
        self.trace: List[Dict[str, Any]] = []
        # The agent may call several tools at once, and they run concurrently;
        # the script must change one call at a time, in the order asked.
        self.lock = asyncio.Lock()
        self._methods: Optional[List[Dict[str, Any]]] = None

    # -- Portal --------------------------------------------------------------

    async def _get(self, path: str, params: Dict[str, Any]) -> Any:
        return await self.rest.get(path, await self.token(), params=params)

    async def search(self, term: str, limit: int = SEARCH_LIMIT, **params: Any) -> List[Dict[str, Any]]:
        if params.get("filter") is not None:
            params["filter"] = json.dumps(params["filter"])
        answer = await self._get(
            "/generalSearch/hybrid", {"query": term, "limit": limit, **params}
        )
        data = answer.get("data", answer) if isinstance(answer, dict) else {}
        return data.get("hits") or []

    async def resolve(self, mentions: List[Dict[str, Any]]) -> Dict[str, Any]:
        answer = await self.rest.post(
            "/generalSearch/resolve", await self.token(), json={"mentions": mentions}, timeout=RESOLVE_TIMEOUT
        )
        return answer.get("data", answer) if isinstance(answer, dict) else {}

    async def methods(self) -> List[Dict[str, Any]]:
        """Every method definition, one row per kind it is mounted on."""
        if self._methods is None:
            answer = await self._get("/method/all", {})
            data = answer.get("data", answer) if isinstance(answer, dict) else {}
            self._methods = data.get("methods") or []
        return self._methods

    async def method_names(self) -> Set[str]:
        return {m.get("name") for m in await self.methods()}

    async def dry_run(self) -> Dict[str, Any]:
        self.dry_runs += 1
        self.last_dry_run = await dry_run_script(self.rest, await self.token(), self.steps, self.collection_uid)
        self._dry_run_steps = copy.deepcopy(self.steps)
        return self.last_dry_run

    def dry_run_is_current(self) -> bool:
        """Whether the last dry run ran the script as it is now."""
        return self.last_dry_run is not None and self._dry_run_steps == self.steps

    # -- what the model sees -------------------------------------------------

    def show_hits(self, hits: List[Dict[str, Any]], usable: bool = True) -> List[Dict[str, Any]]:
        shown = []
        for hit in hits:
            parents = hit.get("parents") or []
            if usable:
                self.seen.update(uids_in([hit.get("uid")] + [p.get("uid") for p in parents]))
            item = {
                "uid": hit["uid"],
                "name": hit.get("name"),
                "nature": hit.get("nature"),
                "category": hit.get("category"),
                "parents": [f"{p.get('name')} ({p.get('uid')})" for p in parents],
                "definition": _short(hit.get("definition")),
            }
            shown.append({k: v for k, v in item.items() if v not in (None, "", [])})
        return shown

    def show_candidates(self, answer: Dict[str, Any], usable: bool) -> List[Dict[str, Any]]:
        shown = []
        for c in answer.get("candidates") or []:
            card = c.get("card") or {}
            if usable:
                self.seen.update(uids_in([c.get("uid")]))
            item = {
                "uid": c["uid"],
                "name": c.get("name"),
                "kinds": card.get("kinds") or [k for level in (card.get("kindChain") or [])[:1] for k in level],
                "definition": _short(card.get("definition")),
                "collection": card.get("collection"),
                "probability": round(c["probability"], 2) if c.get("probability") is not None else None,
            }
            shown.append({k: v for k, v in item.items() if v not in (None, "", [])})
        return shown

    # -- the script ----------------------------------------------------------

    async def check(self, steps: List[Dict[str, Any]], offset: int = 0) -> List[str]:
        """Problems with `steps` as the whole script from position `offset`
        on, with the steps before it already in place; [] when fine."""
        problems: List[str] = []
        names = await self.method_names()
        uid_args = await self._uid_params()
        defined = {s["let"] for s in self.steps[:offset] if s.get("let")}
        if offset + len(steps) > MAX_SCRIPT_STEPS:
            problems.append(f"a script has at most {MAX_SCRIPT_STEPS} steps")

        for i, step in enumerate(steps, start=offset):
            where = f"step {i}"
            if not isinstance(step, dict):
                problems.append(f"{where}: a step is an object {{let?, target, method, args?}}")
                continue
            unknown = set(step) - {"let", "target", "method", "args"}
            if unknown:
                problems.append(f"{where}: unknown field(s) {', '.join(sorted(unknown))}")
            method = step.get("method")
            if method not in names:
                problems.append(f"{where}: no method named {method!r}")
            args = step.get("args") or {}
            if not isinstance(args, dict):
                problems.append(f"{where}: args is an object")
                args = {}

            values = [("target", step.get("target"))] + list(args.items())
            for key, value in values:
                problems += self._check_value(where, key, value, defined, uid_args.get(method, set()))

            let = step.get("let")
            if let is not None:
                if not isinstance(let, str) or not LET_NAME.match(let):
                    problems.append(f"{where}: let {let!r} must be a plain name (letters, digits, _)")
                elif let in defined:
                    problems.append(f"{where}: let {let!r} is already used by an earlier step")
                else:
                    defined.add(let)
        return problems

    def _check_value(self, where: str, key: str, value: Any, defined: Set[str], uid_params: Set[str]) -> List[str]:
        if key == "target" and value is None:
            return [f"{where}: target is missing"]
        if isinstance(value, str) and value.startswith("$") and not value.startswith("$$"):
            ref = REF.match(value)
            if not ref:
                return [f"{where}: {key} {value!r} isn't a reference ($name or $name.key)"]
            if ref.group(1) not in defined:
                return [f"{where}: {key} {value!r}: no earlier step has let {ref.group(1)!r}"]
            return []
        takes_uid = key == "target" or key in uid_params
        if not takes_uid:
            return []
        if not is_uid(value):
            # #36: UIDs are text; Archivist refuses a number where a UID goes.
            return [f"{where}: {not_a_uid_message(key, value)}"]
        # A `#` number names itself ("#34E-1" is 3.4), so it needs no search.
        if not is_number_uid(value) and value not in self.seen:
            return [
                f"{where}: {key} {value} wasn't shown by a search or the menu in this run; "
                "find it first (never guess a UID)"
            ]
        return []

    async def _uid_params(self) -> Dict[str, Set[str]]:
        """For each method, the parameters that take a UID: type uid, or a
        name ending in Uid (`kindUid` is typed number, lore #800)."""
        out: Dict[str, Set[str]] = {}
        for m in await self.methods():
            for p in m.get("params") or []:
                name = p.get("name") or ""
                if p.get("type") == "uid" or name.lower().endswith("uid"):
                    out.setdefault(m.get("name"), set()).add(name)
        return out

    def outline(self, start: int = 0, end: Optional[int] = None) -> List[str]:
        lines = []
        for i, step in enumerate(self.steps[start:end], start=start):
            args = ", ".join(f"{k}={_arg(v)}" for k, v in (step.get("args") or {}).items())
            let = f"{step['let']} = " if step.get("let") else ""
            lines.append(f"{i}: {let}{step['target']}.{step['method']}({args})")
        return lines


def build_tools(run: ImportRun) -> List[Tool]:
    """The tools, each a closure over `run`."""

    @tool(
        name="find_kind",
        description=(
            "Find kinds by name or meaning, to classify a new thing or event. "
            "Each hit has its parents: read them, since a name can mean "
            "something else in the library (\"creeping\" is a kind of "
            "degradation, not of walking). Pick the most specific kind that is "
            "CERTAINLY true of the thing, e.g. man rather than person when the "
            "text says \"the man\". Never make a new kind; if none fits well, "
            "use a broader one and keep the document's word as the description."
        ),
        properties={
            "term": {"type": "string", "description": "A word for the kind, e.g. \"conversation\"."},
            "under": uid_param(
                "Only kinds under this kind (e.g. \"193671\" occurrence, \"730044\" physical object)."
            ),
        },
        required=["term"],
    )
    async def find_kind(ctx, term: str, under: str = None):
        hits = await run.search(term, filter={"type": "constraint", "uid": under or ANYTHING})
        return {"kinds": run.show_hits(hits)}

    @tool(
        name="find_value",
        description=(
            "Find a value of an aspect kind, e.g. term \"black\" in kind \"550003\" "
            "(colour), to pass to addQualifiedAspect as its qualification."
        ),
        properties={
            "kind": uid_param("The aspect kind whose values to search."),
            "term": {"type": "string"},
        },
        required=["kind", "term"],
    )
    async def find_value(ctx, kind: str, term: str):
        hits = await run.search(term, valuesOf=kind)
        return {"values": run.show_hits(hits)}

    @tool(
        name="resolve",
        description=(
            "Before making a person, place or thing the document names or "
            "describes, ask whether it already exists. Send all of a scene's "
            "mentions in one call (up to 25), each with what the document says "
            "about it, so they can be told apart from others with the same "
            "name. Each answer is matched (use `use`), probably-new (make a new "
            "one; the candidates shown can't be used) or ambiguous (choose a "
            "candidate if one is clearly it, else make a new one; the reviewer "
            "is told)."
        ),
        properties={
            "mentions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "mention": {"type": "string", "description": "As written, e.g. \"Mr. Anderson\"."},
                        "want": {"type": "string", "enum": list(WANTS),
                                 "description": "What it is; individual unless it's a kind, value or relation."},
                        "under": uid_param("Only things of this kind, e.g. \"990010\" person."),
                        "description": {"type": "string",
                                        "description": "What the document says it is, in a few words: \"a hacker Morpheus works with\"."},
                        "passage": {"type": "string", "description": "The sentence or two around the mention."},
                        "related": {"type": "array", "items": {"type": "string"},
                                    "description": "Names of things the document connects it to (who it's with, where it is)."},
                    },
                    "required": ["mention"],
                },
            },
        },
        required=["mentions"],
    )
    async def resolve(ctx, mentions: List[Dict[str, Any]]):
        if not mentions:
            return {"error": "Send at least one mention."}
        if len(mentions) > RESOLVE_MAX_MENTIONS:
            return {"error": f"At most {RESOLVE_MAX_MENTIONS} mentions a call; split the scene."}
        for m in mentions:
            under = m.get("under") if isinstance(m, dict) else None
            if under is not None and not is_uid(under):
                return {"error": not_a_uid_message(f"under of {m.get('mention')!r}", under)}
        sent = [_mention(m, run.source) for m in mentions]
        answer = await run.resolve(sent)
        judge = answer.get("judge") or {}
        out = []
        for m, a in zip(sent, answer.get("answers") or []):
            verdict = a.get("verdict")
            item: Dict[str, Any] = {"mention": m["mention"], "verdict": verdict}
            if verdict == "matched":
                run.seen.update(uids_in([a.get("uid")]))
                name = next((c.get("name") for c in a.get("candidates") or [] if c["uid"] == a["uid"]), None)
                item["use"] = {"uid": a["uid"], "name": name}
            elif verdict == "ambiguous":
                item["candidates"] = run.show_candidates(a, usable=True)
                run.ambiguous[m["mention"]] = item["candidates"]
            else:
                item["nearest"] = run.show_candidates(a, usable=False)[:3]
            run.resolutions.append({"mention": m, "verdict": verdict, "uid": a.get("uid"),
                                    "probability": a.get("probability"),
                                    "candidates": [c["uid"] for c in a.get("candidates") or []]})
            out.append(item)
        result: Dict[str, Any] = {"answers": out}
        if not judge.get("available"):
            result["note"] = f"No judge answered ({judge.get('reason')}): every mention is ambiguous; decide yourself."
        return result

    @tool(
        name="describe_method",
        description=(
            "A method's parameters, what it does and the kinds it can be "
            "called on, for one not on the import menu or to check the details."
        ),
        properties={"name": {"type": "string"}},
        required=["name"],
    )
    async def describe_method(ctx, name: str):
        rows = [m for m in await run.methods() if m.get("name") == name]
        if not rows:
            return {"error": f"No method named {name!r}."}
        first = rows[0]
        return {
            "name": name,
            "description": first.get("description"),
            "params": first.get("params"),
            "returns": first.get("returns"),
            "calledOn": [f"{m.get('kindName')} ({m.get('kindUid')}) {m.get('wiringType')}" for m in rows],
        }

    @tool(
        name="add_steps",
        description=(
            "Append steps to the script. A step is {\"let\"?: name, \"target\": "
            "UID or \"$name\", \"method\": name, \"args\"?: {...}}; \"$name\" "
            "(or \"$name.key\") stands for what an earlier step with that let "
            "returned. Checked at once: all the steps are added, or none and "
            "the problems are listed."
        ),
        properties={"steps": {"type": "array", "items": {"type": "object"}}},
        required=["steps"],
    )
    async def add_steps(ctx, steps: List[Dict[str, Any]]):
        problems = await run.check(steps, offset=len(run.steps))
        if problems:
            return {"added": 0, "problems": problems}
        start = len(run.steps)
        run.steps.extend(steps)
        return {"added": len(steps), "from": start, "total": len(run.steps)}

    @tool(
        name="replace_steps",
        description=(
            "Fix the script: replace `count` steps starting at `start` with "
            "`steps` (count 0 inserts, empty steps deletes). The whole script "
            "is checked again; on a problem nothing changes."
        ),
        properties={
            "start": {"type": "integer"},
            "count": {"type": "integer"},
            "steps": {"type": "array", "items": {"type": "object"}},
        },
        required=["start", "count", "steps"],
    )
    async def replace_steps(ctx, start: int, count: int, steps: List[Dict[str, Any]]):
        if start < 0 or count < 0 or start + count > len(run.steps):
            return {"problems": [f"steps {start}..{start + count - 1} aren't in a script of {len(run.steps)}"]}
        candidate = run.steps[:start] + list(steps) + run.steps[start + count:]
        problems = await run.check(candidate)
        if problems:
            return {"replaced": 0, "problems": problems}
        run.steps = candidate
        return {"replaced": count, "with": len(steps), "total": len(run.steps)}

    @tool(
        name="show_script",
        description="The script so far, one line per step (or the steps from start to end).",
        properties={"start": {"type": "integer"}, "end": {"type": "integer"}},
    )
    async def show_script(ctx, start: int = 0, end: int = None):
        return {"total": len(run.steps), "steps": run.outline(start, end)}

    @tool(
        name="dry_run",
        description=(
            "Run the whole script so far without writing anything, and get "
            "whether it ran (else the step that failed and why) and Submit's "
            "check of every fact it would write, with the step that wrote each "
            "refused fact. Takes 10-60 s: run it after a scene, not every step."
        ),
    )
    async def dry_run(ctx):
        if not run.steps:
            return {"ok": False, "refused": "The script has no steps yet."}
        return summarize(await run.dry_run())

    return [find_kind, find_value, resolve, describe_method, add_steps, replace_steps, show_script, dry_run]


def _mention(m: Dict[str, Any], source: Optional[str]) -> Dict[str, Any]:
    """A tool mention as resolve takes it: context in `context`, related names as objects."""
    out: Dict[str, Any] = {"mention": str(m.get("mention", "")).strip(), "want": m.get("want") or "individual"}
    if out["want"] not in WANTS:
        out["want"] = "individual"
    if out["want"] == "value" and not is_uid(m.get("under")):
        out["want"] = "any"  # a value is always a value of some kind; without it, ask for anything
    if is_uid(m.get("under")):
        out["under"] = m["under"]
    context: Dict[str, Any] = {}
    for key, limit in (("description", 500), ("passage", 2000)):
        if m.get(key):
            context[key] = str(m[key])[:limit]
    related = [str(r) for r in (m.get("related") or []) if str(r).strip()][:20]
    if related:
        context["related"] = [{"name": r} for r in related]
    if source:
        context["source"] = source[:300]
    if context:
        out["context"] = context
    return out


def _short(text: Any, limit: int = 160) -> Optional[str]:
    if not text:
        return None
    text = str(text)
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _arg(value: Any) -> str:
    if isinstance(value, str) and not value.startswith("$"):
        return json.dumps(_short(value, 40), ensure_ascii=False)
    return str(value)
