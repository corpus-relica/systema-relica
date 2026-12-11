"""Turning agent steps into progress events on the wire.

Deliberately not token streaming. Wall-clock in a turn is dominated by tool
round-trips, so "ran a GEL query, got 12 facts" tells a user more about what is
happening than tokens arriving would — and it is the single most useful artifact
for debugging prompts, because it shows what the agent actually *did* rather
than what it said about it.

The one rule that shapes this file: **`summary` is a rendering, never a dump.**
A cone read comes back with thousands of facts. Putting that on the wire would
flood the UI, and putting it in the event stream would defeat the purpose of
having summarized the environment diff in the first place.
"""

import json
import logging
import re
import time
from typing import Any, Dict, Optional

from .agent import AgentStep

logger = logging.getLogger(__name__)

# Matches ChatProgressEventSchema in @relica/websocket-contracts (#987).
PROGRESS_EVENT = "nous.chat/progress"

# How much of a rendered summary or argument value survives onto the wire.
MAX_SUMMARY = 200
MAX_ARG_VALUE = 120

# Result keys that carry the interesting count, in the order worth checking.
# Portal is not uniform: search answers `hits` (#1208), most reads `facts`, the
# cone answers `cone`, the model routes answer `models`/`entities`. Anything
# not listed still gets a length if it is a list.
_COUNT_KEYS = (
    "hits",
    "facts",
    "cone",
    "results",
    "models",
    "entities",
    "methods",
    "items",
)


# `[name](entity:UID)` — how the agent writes entities (prompt.py, Answering).
# The final answer renders these as links; a progress line is plain text, so
# there it is just the name.
# A UID is digits or a `#` number, written encoded ("%2334E-1", #33).
_ENTITY_LINK = re.compile(r"\[([^\]]+)\]\(entity:[^)\s]+\)")


def _plain(text: str) -> str:
    return _ENTITY_LINK.sub(r"\1", text)


def _truncate(text: str, limit: int) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _count_of(result: Any) -> Optional[int]:
    """How many things came back, if that is a meaningful question."""
    if isinstance(result, list):
        return len(result)

    if isinstance(result, str):
        # Tool results arrive JSON-encoded through LangChain's ToolMessage.
        try:
            result = json.loads(result)
        except (ValueError, TypeError):
            return None

    if not isinstance(result, dict):
        return None

    for key in ("totalCount", "total"):
        if isinstance(result.get(key), int):
            return result[key]

    for key in _COUNT_KEYS:
        value = result.get(key)
        if isinstance(value, list):
            return len(value)
        if isinstance(value, dict):
            nested = _count_of(value)
            if nested is not None:
                return nested

    for key in ("data", "entity", "environment"):
        if isinstance(result.get(key), (dict, list)):
            nested = _count_of(result[key])
            if nested is not None:
                return nested

    return None


def render_args(args: Optional[Dict[str, Any]]) -> str:
    """Arguments as a short, readable call signature."""
    if not args:
        return ""

    parts = []
    for key in sorted(args):
        value = args[key]
        if value is None:
            continue
        if isinstance(value, (list, tuple)):
            rendered = f"[{len(value)} items]" if len(value) > 3 else repr(list(value))
        elif isinstance(value, str):
            rendered = repr(_truncate(value, MAX_ARG_VALUE))
        else:
            rendered = repr(value)
        parts.append(f"{key}={rendered}")

    return ", ".join(parts)


def summarize(step: AgentStep) -> str:
    """One line describing what happened, for a human watching it happen."""
    if step.kind == "tool_call":
        args = render_args(step.args)
        return _truncate(f"{step.tool}({args})" if args else f"{step.tool}()", MAX_SUMMARY)

    if step.kind == "tool_result":
        count = _count_of(step.result)

        if isinstance(step.result, str) and step.result.startswith("TOOL_ERROR"):
            # Surfaced rather than smoothed over: a failed read must be
            # visible as a failure, since under default-deny it would
            # otherwise be indistinguishable from an empty one.
            return _truncate(step.result, MAX_SUMMARY)

        if count is None:
            return _truncate(step.result, MAX_SUMMARY) if step.result else "done"

        noun = "result" if count == 1 else "results"
        return f"{count} {noun}"

    return _truncate(_plain(step.text or ""), MAX_SUMMARY)


def to_event(step: AgentStep, request_id: str, sequence: int) -> Dict[str, Any]:
    """A `ChatProgressEventSchema` payload for one step.

    `step` is monotonic from 1 so a client can spot a gap. `toolCallId` is what
    pairs a result back to its call — without it a UI cannot match them when the
    agent issues several calls in one step, which it does.
    """
    event: Dict[str, Any] = {
        "requestId": request_id,
        "step": sequence,
        "kind": step.kind,
        "summary": summarize(step),
        "timestamp": int(time.time() * 1000),
    }

    if step.tool:
        event["tool"] = step.tool
    if step.tool_call_id:
        event["toolCallId"] = step.tool_call_id
    if step.kind == "tool_call" and step.args:
        # Arguments ride along on the call so a UI can show the actual query;
        # results never do — that is what `summary` is for.
        event["args"] = step.args

    return event


class ProgressEmitter:
    """Numbers the steps of one turn and puts them on the wire.

    One per turn, because `step` is per-request: a shared counter across
    concurrent turns would produce sequences with holes in them, and a gap is
    exactly what a client is meant to read as "something was lost".
    """

    def __init__(self, server: Any, client_id: str, request_id: Optional[str]):
        self.server = server
        self.client_id = client_id
        self.request_id = request_id
        self.sequence = 0

    async def __call__(self, step: AgentStep) -> None:
        if not self.request_id:
            # Portal routes replies by correlation id; without one it would
            # have to broadcast this to every connected client (#987). Skipped
            # rather than risked — progress is a nicety, disclosure is not.
            return

        self.sequence += 1
        event = to_event(step, self.request_id, self.sequence)

        try:
            await self.server.send_progress_event(self.client_id, event)
        except Exception:
            # A turn must not fail because a progress line could not be sent.
            logger.debug("Could not emit progress step", exc_info=True)
