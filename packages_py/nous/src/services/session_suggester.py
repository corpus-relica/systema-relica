"""Proposals for a modelling session's current step (#1170).

Clarity2 runs modelling sessions: a person defines a new kind step by step.
Portal reads the session's view model as its owner and hands it here with the
owner's credential. This module reads the graph AS THAT PERSON and proposes
values for the current step's fields, "define new" hints and plain
explanations of the step's terms.

It proposes only. The run is bound to `build_registry()`, the read-only tools:
no graph write and no environment management, so asking for a suggestion can
neither change what is true nor move the person's screen. Accepting a proposal
is the person's own SET_FIELD in Clarity2.

What the model answers is not trusted as it stands:

  * A proposed entity must be one a tool returned during this run or one the
    step itself lists (a candidate, a current value, an option, a draft). The
    NOUS prompt's first rule is "never invent a UID", and here it is enforced:
    anything else is dropped before the person sees it.
  * A kind proposed for a field that searches "kinds under X" must have X on its
    path to the root; the lineage is read to check.
  * Field ids, row cells, choices and "define new" procedures must be the
    step's own. Confidence is clamped to 0..1, and each proposal gets an id.
"""

import asyncio
import json
import logging
import re
from typing import Any, Dict, List, Optional, Set, Tuple, Union

from langchain_core.messages import AIMessage, SystemMessage
from langgraph.errors import GraphRecursionError
from langgraph.prebuilt import create_react_agent

from ..agent.model import build_model, cache_control as configured_cache_control
from ..agent.prompt import SEMANTIC_GROUNDING
from ..agent.tool_bridge import bind_tools
from ..tools import ToolContext, ToolRegistry, build_registry
from ..uids import is_draft_id, is_uid
from .definition_generator import to_clause

logger = logging.getLogger(__name__)

# Graph steps one suggestion run may take: about a dozen tool rounds. Enough to
# search, check a few lineages and read a definition or two; far short of a
# runaway loop on the person's 15-minute credential.
SUGGEST_RECURSION_LIMIT = 30

# The person is waiting on a panel, not a conversation.
SUGGEST_TIMEOUT_SECONDS = 120

MAX_ALTERNATIVES = 3
MAX_EXPLANATIONS = 6
# How many of the preview's facts the step description shows.
MAX_PREVIEW_FACTS = 30

# Sources that pick an entity rather than take typed text (write-path.ts:
# `valueType` "defaults to entity when any source picks one").
_ENTITY_SOURCES = {"search", "suggestions", "draft", "child-procedure"}

_CARDINALITY = re.compile(r"^\s*(\d+)\s*,\s*(\d+|n)\s*$", re.IGNORECASE)


class SuggestionError(Exception):
    """A suggestion run that produced nothing usable. The message is for the
    person, in plain words."""


# --------------------------------------------------------------------------
# The system prompt: the same bytes on every request, so it caches. Everything
# about the particular session travels in the user message.
# --------------------------------------------------------------------------

SESSION_DOCTRINE = """\
# Your job here

A person is defining something new in Relica, step by step, in a modelling
session. Each message shows the session's CURRENT STEP: its fields, what each
asks, what is filled in, and what the step already offers. You propose values
for this step's fields. You set nothing: the person accepts or ignores each
proposal.

You read the graph as that person, in their collections. You cannot change it.

## Never fabricate a UID

Every entity you propose must be one a tool returned to you in this run, or one
the step itself lists (a candidate, a current value, a choice, a draft). Never
invent, guess or adjust a UID. A made-up UID is very likely a real entity, just
the wrong one. Anything you propose that you did not read is discarded before
the person sees it.

## Entity fields

- A field that searches "kinds under X (uid N)" takes a kind in the subtype
  cone of X, X included. Find candidates with `search_text`, then confirm with
  `get_specialization_hierarchy` that N is on the candidate's path to the root.
  A candidate that is not under X is wrong however good its name. Anything
  proposed outside the cone is discarded.
- For a supertype, propose the most specific kind that fits. Read the
  candidate's definition (`get_model`) and compare the new kind with the
  candidate's other subtypes: the new kind should be a special case of it,
  and a sibling of those.
- Offer up to three alternatives: other kinds that fit, each with a short
  reason.
- `reasons` in plain words: where the kind sits (its parent, its category), why
  it fits, what its nearest siblings are.
- Confidence: 0.8 or more only when name, definition and lineage all fit; about
  0.5 when plausible. Below 0.3, do not propose it.
- Entities defined earlier in this session (drafts, whose ids are negative
  text such as "-1") may be proposed for a field that takes drafts.

## Names: look before anything new

Whenever the step names what is being defined, and before you suggest defining
anything new, search for that name and its close synonyms. The library has
same-name kinds in the wrong sense ("place" is a role, "settlement" is gravity
separation, "finding" is an activity), so read the lineage of every hit before
trusting it. If the name being defined already exists in the same sense, say so
in an explanation, naming the existing kind, its UID and its parent, so the
person can use it instead of defining a duplicate.

## Something that does not exist yet

When a field needs an entity that is not in the graph, and the field offers
"Define new" (a child procedure), give a hint with that procedure's id and the
name the new entity should have, instead of a proposal.

## Definition fields

A text field marked "suggest a definition" takes the clause that completes
"a <name> is a <supertype> …": a fragment starting with "that", e.g. "that is
intended for carrying one person". It says what sets the new kind apart from
its supertype's other subtypes. Read the supertype's own definition first and
follow its style.

## Other text fields and choices

For a field with fixed choices, propose one of the choices exactly as written.
A cardinality is "min,max", with "n" for no maximum. For names (synonyms,
abbreviations, codes), propose only ones in common use; propose nothing rather
than invent.

## Explanations

One or two plain sentences for each Gellish term the step uses that a newcomer
may not know (e.g. supertype, defining aspect, role player), plus any name
clash you found. At most six.

## Answer

Keep the run short: a handful of reads, not dozens. When done, answer with ONE
JSON object and nothing else:

{
  "proposals": [
    {
      "fieldId": "supertype",
      "value": {"uid": "123", "name": "vehicle"},
      "confidence": 0.8,
      "reasons": "…",
      "alternatives": [{"value": {"uid": "456", "name": "…"}, "reasons": "…"}]
    },
    {"fieldId": "definition", "value": "that …", "confidence": 0.6, "reasons": "…", "alternatives": []}
  ],
  "hints": [
    {"fieldId": "…", "procedureId": "…", "name": "…", "reason": "…"}
  ],
  "explanations": ["…"]
}

A text value is a string; an entity value is {"uid", "name"}, its uid text as
the step and the tools give it ("730044", "#34E-1", a draft's "-1"). For a cell of a
row field, add "row" (0-based; the next free index for a new row) and
"column" (the column's id). Use field ids exactly as the step gives them, and
propose only for the current step. An empty list is a fine answer: propose
nothing rather than something you are unsure of.
"""


def build_suggester_prompt() -> str:
    """The suggester's system prompt. Takes nothing, on purpose: it must be the
    same text for every request or prompt caching never hits."""
    return f"{SEMANTIC_GROUNDING}\n{SESSION_DOCTRINE}"


# --------------------------------------------------------------------------
# The step, described for the model
# --------------------------------------------------------------------------


def _entity_text(ref: Dict[str, Any]) -> str:
    draft = ", draft" if ref.get("isDraft") else ""
    return f"{ref.get('name') or '(unnamed)'} (uid {ref.get('uid')}{draft})"


def _value_text(value: Any) -> str:
    """A current value as the model reads it."""
    if value is None or value == "" or value == []:
        return "(empty)"
    if isinstance(value, dict):
        if "uid" in value:
            return _entity_text(value)
        if "min" in value and "max" in value:
            return f"{value['min']},{value['max']}"
        # A row: its cells by column id.
        return "{" + "; ".join(f"{k}: {_value_text(v)}" for k, v in value.items()) + "}"
    if isinstance(value, list):
        return "[" + ", ".join(_value_text(v) for v in value) + "]"
    return json.dumps(value) if isinstance(value, str) else str(value)


def _source_text(source: Dict[str, Any]) -> str:
    kind = source.get("kind")
    if kind == "context":
        return "typed"
    if kind == "search":
        search = source.get("search") or {}
        label = search.get("label") or "entities"
        values = search.get("type") == "values-of"
        if search.get("fromColumn"):
            where = "the values of" if values else "under"
            return f'search: {label}, {where} the kind in column "{search["fromColumn"]}"' + (
                " (search_text with valuesOf)" if values else ""
            )
        if values:
            return f"search: {label} (the values of uid {search.get('uid')} and its subtypes; search_text with valuesOf)"
        what = "individuals classified under" if search.get("type") == "individuals-of" else "kinds under"
        return f"search: {label} ({what} uid {search.get('uid')}, that kind included)"
    if kind == "suggestions":
        return f"suggestions ({source.get('query')})"
    if kind == "draft":
        return f"entities defined earlier in this session ({', '.join(source.get('categories') or [])})"
    if kind == "child-procedure":
        label = f' "{source["label"]}"' if source.get("label") else ""
        return f"Define new{label}: procedure {source.get('procedureId')}"
    return str(kind)


def _field_lines(
    spec: Dict[str, Any],
    current: Any,
    candidates: List[Dict[str, Any]],
    issues: List[Dict[str, Any]],
    indent: str,
) -> List[str]:
    flags = ["required" if spec.get("required") else "optional", field_value_type(spec)]
    if spec.get("many") or spec.get("columns"):
        flags.append("a list")
    lines = [f"{indent}- `{spec.get('id')}`: {spec.get('label')} ({', '.join(flags)})"]
    inner = indent + "  "
    if spec.get("description"):
        lines.append(f"{inner}Asks: {spec['description']}")
    sources = spec.get("sources") or []
    if sources:
        lines.append(f"{inner}Takes: " + "; ".join(_source_text(s) for s in sources))
    if spec.get("options"):
        choices = [
            _value_text(o.get("value")) + (f' "{o["label"]}"' if o.get("label") else "")
            for o in spec["options"]
        ]
        lines.append(f"{inner}Choices: " + "; ".join(choices))
    suggest = spec.get("suggestDefinition")
    if suggest:
        lines.append(
            f'{inner}Suggest a definition: the clause completing "a <{suggest.get("nameField")}>'
            f' is a <{suggest.get("supertypeField")}> …"'
        )
    if current is not None:
        lines.append(f"{inner}Current value: {_value_text(current)}")
    if candidates:
        offered = [
            _entity_text(c) + (f": {c['rationale']}" if c.get("rationale") else "")
            for c in candidates
        ]
        lines.append(f"{inner}Offered: " + "; ".join(offered))
    for issue in issues or []:
        lines.append(f"{inner}Problem ({issue.get('severity')}): {issue.get('message')}")
    return lines


def render_step(view_model: Dict[str, Any]) -> str:
    """The user message: the session's current step, in plain text."""
    step = view_model.get("currentStep") or {}
    frame = view_model.get("activeFrame") or {}
    lines: List[str] = []

    stack = view_model.get("stack") or []
    if len(stack) > 1:
        path = " > ".join(
            f"{f.get('label')}" + (f" ({f['subjectName']})" if f.get("subjectName") else "")
            for f in stack
        )
        lines.append(f"Session stack, root first: {path}")
    subject = f', defining "{frame["subjectName"]}"' if frame.get("subjectName") else ""
    lines.append(f"Procedure: {frame.get('label')} ({frame.get('procedureId')}){subject}")
    lines.append(
        f"Current step {view_model.get('stepNumber')} of {view_model.get('stepCount')}: "
        f"{step.get('label')} (id {step.get('id')})"
    )
    if step.get("description"):
        lines.append(step["description"])

    lines.append("")
    lines.append("Fields:")
    resolved = {
        (rf.get("spec") or {}).get("id"): rf for rf in view_model.get("resolvedFields") or []
    }
    for spec in step.get("fields") or []:
        rf = resolved.get(spec.get("id")) or {}
        lines.extend(
            _field_lines(
                spec,
                rf.get("currentValue"),
                rf.get("candidates") or [],
                rf.get("validationIssues") or [],
                "",
            )
        )
        column_candidates = rf.get("columnCandidates") or {}
        for column in spec.get("columns") or []:
            lines.extend(
                _field_lines(
                    column, None, column_candidates.get(column.get("id")) or [], [], "    "
                )
            )

    drafts = view_model.get("drafts") or []
    if drafts:
        lines.append("")
        lines.append("Defined earlier in this session (drafts):")
        for d in drafts:
            state = "done" if d.get("complete") else "in progress"
            lines.append(
                f"- {d.get('name')} (uid {d.get('uid')}, draft, {d.get('category')}, {state})"
            )

    issues = view_model.get("validationIssues") or []
    if issues:
        lines.append("")
        lines.append("Problems with the step:")
        lines.extend(f"- ({i.get('severity')}) {i.get('message')}" for i in issues)

    preview = view_model.get("preview") or {}
    facts = preview.get("facts") or []
    if facts:
        lines.append("")
        lines.append("What the session would write so far:")
        for fact in facts[:MAX_PREVIEW_FACTS]:
            lines.append(
                f"- {fact.get('lh_object_name')} ({fact.get('lh_object_uid')}) > "
                f"{fact.get('rel_type_name')} ({fact.get('rel_type_uid')}) > "
                f"{fact.get('rh_object_name')} ({fact.get('rh_object_uid')})"
            )
        if len(facts) > MAX_PREVIEW_FACTS:
            lines.append(f"- … and {len(facts) - MAX_PREVIEW_FACTS} more")
    for label, key in (("Preview errors", "errors"), ("Preview warnings", "warnings")):
        if preview.get(key):
            lines.append(f"{label}: " + "; ".join(str(m) for m in preview[key]))

    lines.append("")
    lines.append("Propose values for this step's fields, then answer with the JSON object.")
    return "\n".join(lines)


# --------------------------------------------------------------------------
# What the run has seen
# --------------------------------------------------------------------------


def _as_uid(value: Any) -> Optional[str]:
    """A UID or a draft's id, as text (#36), else None.

    Clarity2 sends both as text: a UID as digits or a `#` number ("#34E-1"),
    a draft (an entity defined earlier in this session) as negative text
    ("-1", #31). A number is neither: Clarity2 refuses one where a UID goes,
    so it is never converted."""
    return value if is_uid(value) or is_draft_id(value) else None


def _as_row(value: Any) -> Optional[int]:
    """A table field's row index, 0 and up; an index, not a UID."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, str) and re.fullmatch(r"\d+", value.strip()):
        return int(value.strip())
    return None


# Keys that hold an entity's UID; a fact's, collection's or context's never
# makes a UID "seen" (a fact UID is not something to put in a field).
_ENTITY_UID_KEYS = {
    "uid",
    "uids",
    "lh_object_uid",
    "rh_object_uid",
    "rel_type_uid",
    "lh_role_uid",
    "rh_role_uid",
}


def collect_uids(value: Any, into: Dict[str, Optional[str]]) -> None:
    """Every UID in a tool result, with the name that sits next to it.

    Keyed on the entity-UID field names (`uid`, `lh_object_uid`,
    `rel_type_uid`, `uids`, …) rather than every integer, so a page number, a
    count, a fact UID or a collection UID never makes a UID "seen". The name comes from the matching `_name`
    key (`lh_object_uid` -> `lh_object_name`) or, for a bare `uid`, `name`.
    """
    if isinstance(value, list):
        for item in value:
            collect_uids(item, into)
        return
    if not isinstance(value, dict):
        return
    for key, item in value.items():
        if isinstance(key, str) and key in _ENTITY_UID_KEYS:
            name_key = "name" if key == "uid" else re.sub(r"(?i)uids?$", "name", key)
            name = value.get(name_key) if name_key != key else None
            for candidate in item if isinstance(item, list) else [item]:
                uid = _as_uid(candidate)
                if uid is not None:
                    if isinstance(name, str) and name and not into.get(uid):
                        into[uid] = name
                    else:
                        into.setdefault(uid, None)
        if isinstance(item, (dict, list)):
            collect_uids(item, into)


def seed_from_view_model(view_model: Dict[str, Any]) -> Dict[str, Optional[str]]:
    """The entities the step itself lists: Clarity2 read them from the graph,
    so the model may propose them without reading them again."""
    seen: Dict[str, Optional[str]] = {}

    def add_ref(ref: Any) -> None:
        if isinstance(ref, dict) and _as_uid(ref.get("uid")) is not None and not ref.get("isDraft"):
            uid = _as_uid(ref["uid"])
            if ref.get("name") or uid not in seen:
                seen[uid] = ref.get("name") or seen.get(uid)

    def add_value(value: Any) -> None:
        if isinstance(value, list):
            for item in value:
                add_value(item)
        elif isinstance(value, dict):
            if "uid" in value:
                add_ref(value)
            else:
                for cell in value.values():
                    add_value(cell)

    def add_spec(spec: Dict[str, Any]) -> None:
        for source in spec.get("sources") or []:
            search = source.get("search") or {}
            uid = _as_uid(search.get("uid"))
            if uid is not None:
                # The search's label ("kinds of physical object") is not the
                # kind's name, so no name is recorded for it.
                seen.setdefault(uid, None)
        for option in spec.get("options") or []:
            add_value(option.get("value"))
        for column in spec.get("columns") or []:
            add_spec(column)

    for spec in (view_model.get("currentStep") or {}).get("fields") or []:
        add_spec(spec)
    for rf in view_model.get("resolvedFields") or []:
        add_value(rf.get("currentValue"))
        add_value(rf.get("candidates") or [])
        for candidates in (rf.get("columnCandidates") or {}).values():
            add_value(candidates)
    return seen


class _RecordingRegistry:
    """The read registry, noting every UID its results carry.

    Wraps rather than subclasses: the registry is process-wide and shared, and
    what one run saw must not count as seen for another person's run.
    """

    def __init__(self, registry: ToolRegistry, seen: Dict[str, Optional[str]]):
        self._registry = registry
        self._seen = seen

    def all(self):
        return self._registry.all()

    async def invoke(self, name: str, ctx: ToolContext, arguments: Dict[str, Any] = None) -> Any:
        result = await self._registry.invoke(name, ctx, arguments)
        collect_uids(result, self._seen)
        return result


# --------------------------------------------------------------------------
# The answer: parsed, then checked against the step and what was seen
# --------------------------------------------------------------------------


def parse_answer(text: str) -> Dict[str, Any]:
    """The JSON object in the model's final message.

    Tolerates a fenced block or prose around the object, since models add both
    whatever they are told.
    """
    if not text or not text.strip():
        raise SuggestionError("NOUS gave no answer for this step.")
    fenced = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.DOTALL)
    candidates = [fenced.group(1)] if fenced else []
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        candidates.append(text[start : end + 1])
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except ValueError:
            continue
        if isinstance(parsed, dict):
            return parsed
    raise SuggestionError("NOUS's answer for this step could not be read.")


def field_value_type(spec: Dict[str, Any]) -> str:
    if spec.get("valueType"):
        return spec["valueType"]
    if any((s or {}).get("kind") in _ENTITY_SOURCES for s in spec.get("sources") or []):
        return "entity"
    if any(isinstance((o or {}).get("value"), dict) for o in spec.get("options") or []):
        return "entity"
    return "text"


def _source_kinds(spec: Dict[str, Any]) -> Set[str]:
    return {(s or {}).get("kind") for s in spec.get("sources") or []}


def _clamp(value: Any, default: float = 0.5) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number:  # NaN
        return default
    return min(1.0, max(0.0, number))


Value = Union[Dict[str, Any], str]


class _Validator:
    """Checks one answer against one step."""

    def __init__(self, view_model: Dict[str, Any], seen: Dict[str, Optional[str]]):
        self.view_model = view_model
        self.seen = seen
        self.fields = {
            spec.get("id"): spec
            for spec in (view_model.get("currentStep") or {}).get("fields") or []
            if spec.get("id")
        }
        # Only drafts a field could take: finished, and not the one the
        # active frame is defining (Clarity2 refuses the others).
        active_frame = ((view_model.get("activeFrame") or {}).get("frameId"))
        self.drafts = {
            _as_uid(d.get("uid")): d
            for d in view_model.get("drafts") or []
            if _as_uid(d.get("uid")) is not None
            and d.get("complete")
            and d.get("createdByFrameId") != active_frame
        }

    def target(self, raw: Dict[str, Any]) -> Optional[Tuple[str, Optional[int], Optional[str], Dict[str, Any]]]:
        """(fieldId, row, column, spec of what is filled), or None."""
        field = self.fields.get(raw.get("fieldId"))
        if field is None:
            return None
        columns = {c.get("id"): c for c in field.get("columns") or []}
        column_id = raw.get("column")
        if not columns:
            return (raw["fieldId"], None, None, field) if column_id in (None, "") else None
        row = _as_row(raw.get("row"))
        if column_id not in columns or row is None:
            return None
        return raw["fieldId"], row, column_id, columns[column_id]

    def value(self, raw: Any, spec: Dict[str, Any]) -> Optional[Value]:
        """The value as the proposal carries it, or None when it is not one this
        field can take."""
        options = spec.get("options") or []
        kinds = _source_kinds(spec)
        value_type = field_value_type(spec)

        if isinstance(raw, dict) or _as_uid(raw) is not None and value_type == "entity":
            if value_type != "entity" and not any(isinstance(o.get("value"), dict) for o in options):
                return None
            uid = _as_uid(raw.get("uid") if isinstance(raw, dict) else raw)
            if uid is None:
                return None
            entity_options = {
                _as_uid(o["value"].get("uid")): o["value"]
                for o in options
                if isinstance(o.get("value"), dict)
            }
            if entity_options and uid not in entity_options:
                return None
            if uid in self.drafts:
                draft = self.drafts[uid]
                sources = spec.get("sources") or []
                takes = any(
                    (s or {}).get("kind") == "draft"
                    and draft.get("category") in ((s or {}).get("categories") or [])
                    or (s or {}).get("kind") == "child-procedure"
                    and (s or {}).get("procedureId") == draft.get("procedureId")
                    for s in sources
                )
                if not takes:
                    return None
                return {"uid": uid, "name": draft.get("name") or "", "isDraft": True}
            if is_draft_id(uid):
                return None  # a draft this field can't take, or no longer there
            if uid not in self.seen:
                return None
            model_name = raw.get("name") if isinstance(raw, dict) else None
            name = self.seen.get(uid) or (model_name if isinstance(model_name, str) else "") or ""
            return {"uid": uid, "name": name, "isDraft": False}

        if not isinstance(raw, str) or not raw.strip():
            return None
        text = raw.strip()
        text_options = [o.get("value") for o in options if isinstance(o.get("value"), str)]
        if text_options:
            match = next((o for o in text_options if o.lower() == text.lower()), None)
            return match
        if value_type == "cardinality":
            m = _CARDINALITY.match(text)
            return f"{m.group(1)},{m.group(2).lower()}" if m else None
        if value_type == "entity" and "context" not in kinds:
            # A name for something new belongs in a "define new" hint.
            return None
        if spec.get("suggestDefinition"):
            return to_clause(text)
        return text

    def proposals(self, raw_list: Any) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        keys: Set[Tuple] = set()
        for raw in raw_list if isinstance(raw_list, list) else []:
            if not isinstance(raw, dict):
                continue
            target = self.target(raw)
            if target is None:
                logger.info("Dropped a proposal for an unknown field: %r", raw.get("fieldId"))
                continue
            field_id, row, column, spec = target
            value = self.value(raw.get("value"), spec)
            if value is None:
                logger.info("Dropped a proposal for %s: its value is not one the field takes or was never read", field_id)
                continue
            key = (field_id, row, column, _value_key(value))
            if key in keys:
                continue
            keys.add(key)

            alternatives = []
            alt_keys = {_value_key(value)}
            for alt in raw.get("alternatives") or []:
                if not isinstance(alt, dict):
                    continue
                alt_value = self.value(alt.get("value"), spec)
                if alt_value is None or _value_key(alt_value) in alt_keys:
                    continue
                alt_keys.add(_value_key(alt_value))
                entry: Dict[str, Any] = {"value": alt_value}
                if isinstance(alt.get("reasons"), str) and alt["reasons"].strip():
                    entry["reasons"] = alt["reasons"].strip()
                alternatives.append(entry)
                if len(alternatives) >= MAX_ALTERNATIVES:
                    break

            proposal: Dict[str, Any] = {"fieldId": field_id}
            if row is not None:
                proposal["row"] = row
                proposal["column"] = column
            proposal.update(
                {
                    "value": value,
                    "confidence": _clamp(raw.get("confidence")),
                    "reasons": raw["reasons"].strip() if isinstance(raw.get("reasons"), str) else "",
                    "alternatives": alternatives,
                }
            )
            out.append(proposal)
        return out

    def hints(self, raw_list: Any) -> List[Dict[str, Any]]:
        out = []
        for raw in raw_list if isinstance(raw_list, list) else []:
            if not isinstance(raw, dict):
                continue
            field = self.fields.get(raw.get("fieldId"))
            name = raw.get("name")
            if field is None or not isinstance(name, str) or not name.strip():
                continue
            procedures = [
                s.get("procedureId")
                for spec in [field, *(field.get("columns") or [])]
                for s in spec.get("sources") or []
                if (s or {}).get("kind") == "child-procedure" and s.get("procedureId")
            ]
            procedure = raw.get("procedureId")
            if procedure not in procedures:
                if len(set(procedures)) != 1:
                    continue
                procedure = procedures[0]
            out.append(
                {
                    "kind": "define-new",
                    "fieldId": raw["fieldId"],
                    "procedureId": procedure,
                    "name": name.strip(),
                    "reason": raw["reason"].strip() if isinstance(raw.get("reason"), str) else "",
                }
            )
        return out


def _value_key(value: Value) -> Any:
    return ("uid", value["uid"]) if isinstance(value, dict) else ("text", value.lower())


def validate_answer(
    answer: Dict[str, Any],
    view_model: Dict[str, Any],
    seen: Dict[str, Optional[str]],
) -> Dict[str, Any]:
    """StepSuggestions from the model's answer, keeping only what holds up.

    Proposal ids are assigned here, in order: `<stepId>-1`, `<stepId>-2`, ….
    """
    validator = _Validator(view_model, seen)
    step_id = (view_model.get("currentStep") or {}).get("id") or ""
    proposals = validator.proposals(answer.get("proposals"))
    for index, proposal in enumerate(proposals, start=1):
        proposal["id"] = f"{step_id}-{index}"

    explanations = [
        e.strip()
        for e in answer.get("explanations") or []
        if isinstance(e, str) and e.strip()
    ][:MAX_EXPLANATIONS]

    return {
        "sessionId": view_model.get("sessionId") or "",
        "stepId": step_id,
        "proposals": proposals,
        "hints": validator.hints(answer.get("hints")),
        "explanations": explanations,
    }


def _constraint_uids(spec: Dict[str, Any]) -> List[str]:
    """The roots of the spec's "kinds under X" searches."""
    uids = []
    for source in spec.get("sources") or []:
        search = (source or {}).get("search") or {}
        if source.get("kind") == "search" and search.get("type") == "constraint":
            uid = _as_uid(search.get("uid"))
            if uid is not None:
                uids.append(uid)
    return uids


def _spec_for(view_model: Dict[str, Any], proposal: Dict[str, Any]) -> Dict[str, Any]:
    for spec in (view_model.get("currentStep") or {}).get("fields") or []:
        if spec.get("id") == proposal["fieldId"]:
            if "column" in proposal:
                return next(
                    (c for c in spec.get("columns") or [] if c.get("id") == proposal["column"]),
                    {},
                )
            return spec
    return {}


async def keep_within_constraints(
    suggestions: Dict[str, Any],
    view_model: Dict[str, Any],
    registry: ToolRegistry,
    ctx: ToolContext,
) -> Dict[str, Any]:
    """Drop kinds proposed for a "kinds under X" field that are not under X.

    Reads each candidate's specialization hierarchy (once per UID). An
    alternative that fails is dropped; a proposal whose value fails is dropped
    whole. When the lineage cannot be read, the value is kept: it is a
    proposal, and Clarity2 checks the person's choice at preview anyway.
    """
    lineages: Dict[str, Optional[Set[str]]] = {}

    async def lineage(uid: str) -> Optional[Set[str]]:
        if uid not in lineages:
            try:
                hierarchy = await registry.invoke("get_specialization_hierarchy", ctx, {"uid": uid})
                # Portal answers {success, data: {facts, entities}}.
                body = hierarchy or {}
                if isinstance(body, dict) and isinstance(body.get("data"), dict):
                    body = body["data"]
                uids: Dict[str, Optional[str]] = {}
                collect_uids(body.get("facts") or [], uids)
                collect_uids(body.get("entities") or [], uids)
                # Nothing read is not "under nothing": unknown, so kept.
                lineages[uid] = set(uids) or None
            except Exception as exc:
                logger.warning("Could not read the lineage of %s to check a proposal: %s", uid, exc)
                lineages[uid] = None
        return lineages[uid]

    async def fits(value: Value, roots: List[str]) -> bool:
        if not isinstance(value, dict) or value.get("isDraft") or value["uid"] in roots:
            return True
        found = await lineage(value["uid"])
        return found is None or any(root in found for root in roots)

    kept = []
    for proposal in suggestions["proposals"]:
        roots = _constraint_uids(_spec_for(view_model, proposal))
        if not roots:
            kept.append(proposal)
            continue
        if not await fits(proposal["value"], roots):
            logger.info("Dropped a proposal for %s: not under %s", proposal["fieldId"], roots)
            continue
        proposal["alternatives"] = [
            alt for alt in proposal["alternatives"] if await fits(alt["value"], roots)
        ]
        kept.append(proposal)
    suggestions["proposals"] = kept
    return suggestions


# --------------------------------------------------------------------------
# The run
# --------------------------------------------------------------------------


# "Work out the cache marker from the configured model", as distinct from an
# explicit None, which means "no marker" (as in agent.py).
_FROM_CONFIG = object()


class SessionSuggester:
    """One short, read-only agent run per request, as the asking person."""

    def __init__(
        self,
        registry: Optional[ToolRegistry] = None,
        model: Any = None,
        recursion_limit: int = SUGGEST_RECURSION_LIMIT,
        timeout_seconds: float = SUGGEST_TIMEOUT_SECONDS,
        cache_control: Any = _FROM_CONFIG,
    ):
        # Reads only, whatever the caller has at hand: suggesting must not
        # write to the graph or move the person's screen.
        self.registry = registry if registry is not None else build_registry()
        self._model = model
        self.recursion_limit = recursion_limit
        self.timeout_seconds = timeout_seconds
        self.cache_control = (
            configured_cache_control() if cache_control is _FROM_CONFIG else cache_control
        )
        self.system_prompt = build_suggester_prompt()

    @property
    def model(self) -> Any:
        # Built on first use, so constructing a suggester needs no API key.
        if self._model is None:
            self._model = build_model()
        return self._model

    def _prompt(self) -> Union[str, SystemMessage]:
        if not self.cache_control:
            return self.system_prompt
        return SystemMessage(
            content=[{"type": "text", "text": self.system_prompt, "cache_control": self.cache_control}]
        )

    async def _final_text(self, view_model: Dict[str, Any], ctx: ToolContext, seen) -> str:
        graph = create_react_agent(
            self.model,
            bind_tools(_RecordingRegistry(self.registry, seen), ctx),
            prompt=self._prompt(),
        )
        state = await graph.ainvoke(
            {"messages": [{"role": "user", "content": render_step(view_model)}]},
            {"recursion_limit": self.recursion_limit},
        )
        for msg in reversed(state.get("messages") or []):
            if isinstance(msg, AIMessage) and not getattr(msg, "tool_calls", None):
                return (msg.text or "").strip()
        return ""

    async def suggest(self, view_model: Dict[str, Any], ctx: ToolContext) -> Dict[str, Any]:
        """StepSuggestions for the view model's current step.

        Raises SuggestionError, in plain words, when nothing usable came back.
        """
        if not (view_model.get("currentStep") or {}).get("fields"):
            raise SuggestionError("This step has no fields to suggest anything for.")

        seen = seed_from_view_model(view_model)
        try:
            text = await asyncio.wait_for(
                self._final_text(view_model, ctx, seen), timeout=self.timeout_seconds
            )
        except asyncio.TimeoutError:
            raise SuggestionError(
                "NOUS took too long to look into this step. Try again, or fill it in by hand."
            ) from None
        except GraphRecursionError:
            raise SuggestionError(
                "NOUS could not settle on suggestions for this step within its step limit."
            ) from None
        except SuggestionError:
            raise
        except Exception as exc:
            logger.error("Session suggestion run failed: %s", exc, exc_info=True)
            raise SuggestionError(f"NOUS could not suggest anything for this step: {exc}") from exc

        suggestions = validate_answer(parse_answer(text), view_model, seen)
        return await keep_within_constraints(suggestions, view_model, self.registry, ctx)
