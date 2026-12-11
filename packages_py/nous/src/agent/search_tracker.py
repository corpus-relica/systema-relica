"""Which hit of a search the agent went on to use, within one turn (#1204).

Fed the turn's steps in order, it pairs each `search_text` call with its hits
and watches the calls after it. The PICK is the first later call whose `uid`
(or one of whose `uids`) is among that search's hits: searching "bike", then
reading `get_model(uid=<bicycle>)`, picks bicycle. A hit the final answer only
links (`[bicycle](entity:…)`) is kept apart, in `linkedInAnswer`: an answer
can link things the agent never weighed, so a link is not a choice.

A pick in a later turn is not seen; each turn has its own tracker.

Since #965 a pick says how the search found it (`found`: name, meaning or
both, from the tool's answer), and each record whether meaning search ran
(`vectors`: used, skipped or unavailable), so a later eval set can see how
often a meaning match is the one used.

Records carry the search as the agent sent it, the hit count and the pick —
never who asked, in which environment or conversation, nor the hits'
definitions (`services/search_log.py`).
"""

import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..uids import uid_from_link, uid_text
from .results import TOOL_ERROR_PREFIX

SEARCH_TOOL = "search_text"

# Calls whose UIDs are not a choice of the thing: taking it OUT of the
# environment. `search_text` is not here because its own UIDs (kindUID,
# valuesOf) are filters, and it is never a pick in the first place.
NOT_A_PICK = frozenset({SEARCH_TOOL, "unload_entity", "unload_entities"})

# The answer's entity links, as the prompt asks for them (#1087): the UID is
# digits, or a `#` number written encoded, "%2334E-1" (#33); read either way.
ENTITY_LINK = re.compile(r"\(entity:([^)\s]+)\)")


def _uid(value: Any) -> Optional[str]:
    """`value` when it is a UID (text, #36), else None; a number never is."""
    return uid_text(value)


def _uids_in(args: Dict[str, Any]) -> List[str]:
    """The UIDs a call names, in argument order: `uid`, then each of `uids`."""
    found = [_uid(args.get("uid"))]
    uids = args.get("uids")
    if isinstance(uids, list):
        found.extend(_uid(item) for item in uids)
    return [uid for uid in found if uid is not None]


def _answer(result: Any) -> Optional[Dict[str, Any]]:
    """A search result as a dict with a hit list, or None when it failed."""
    if isinstance(result, str):
        if result.startswith(TOOL_ERROR_PREFIX):
            return None
        try:
            result = json.loads(result)
        except ValueError:
            return None
    if not isinstance(result, dict) or not isinstance(result.get("hits"), list):
        return None
    return result


def _vectors(result: Any) -> Optional[str]:
    """Whether meaning search ran for this answer: used, skipped, unavailable."""
    answer = _answer(result)
    retrieval = answer.get("retrieval") if answer else None
    return retrieval.get("vectors") if isinstance(retrieval, dict) else None


def _hits(result: Any) -> Optional[List[Dict[str, Any]]]:
    """A search result's hits, or None when it failed or has no hit list."""
    result = _answer(result)
    if result is None:
        return None
    hits = []
    for rank, hit in enumerate(result["hits"], start=1):
        if not isinstance(hit, dict) or _uid(hit.get("uid")) is None:
            continue
        parents = hit.get("parents") or []
        first = parents[0] if parents and isinstance(parents[0], dict) else {}
        hits.append(
            {
                "uid": _uid(hit["uid"]),
                "name": hit.get("name"),
                "kindName": first.get("name") or None,
                "rank": rank,
                "found": hit.get("found"),
            }
        )
    return hits


class _Search:
    def __init__(self, args: Dict[str, Any]):
        self.args = args
        self.hits: Optional[List[Dict[str, Any]]] = None
        self.vectors: Optional[str] = None
        self.answered = False
        self.picked: Optional[Dict[str, Any]] = None
        self.linked: List[str] = []

    def hit(self, uid: str) -> Optional[Dict[str, Any]]:
        for hit in self.hits or []:
            if hit["uid"] == uid:
                return hit
        return None

    def record(self, turn_id: str, ts: str) -> Dict[str, Any]:
        return {
            "ts": ts,
            "turn": turn_id,
            "query": self.args.get("searchTerm"),
            "kindUID": self.args.get("kindUID"),
            "valuesOf": self.args.get("valuesOf"),
            "limit": self.args.get("limit"),
            "resultCount": len(self.hits) if self.hits is not None else None,
            "vectors": self.vectors,
            "error": self.answered and self.hits is None,
            "picked": self.picked,
            "linkedInAnswer": self.linked,
        }


class SearchTracker:
    """One turn's searches and what became of their hits."""

    def __init__(self) -> None:
        self._searches: List[_Search] = []
        self._by_call: Dict[str, _Search] = {}

    def step(self, step: Any) -> None:
        """Take one `AgentStep` (anything with its fields), in turn order."""
        kind = getattr(step, "kind", None)
        tool = getattr(step, "tool", None)
        call_id = getattr(step, "tool_call_id", None)

        if kind == "tool_call" and tool == SEARCH_TOOL:
            search = _Search(dict(getattr(step, "args", None) or {}))
            self._searches.append(search)
            if call_id:
                self._by_call[call_id] = search
        elif kind == "tool_result" and tool == SEARCH_TOOL:
            search = self._by_call.get(call_id)
            if search is not None:
                search.answered = True
                result = getattr(step, "result", None)
                search.hits = _hits(result)
                search.vectors = _vectors(result)
        elif kind == "tool_call" and tool not in NOT_A_PICK:
            for uid in _uids_in(getattr(step, "args", None) or {}):
                self._pick(uid)

    def _pick(self, uid: str) -> None:
        """Give `uid` to the most recent search still unpicked that found it."""
        for search in reversed(self._searches):
            if search.picked is None:
                hit = search.hit(uid)
                if hit is not None:
                    search.picked = dict(hit)
                    return

    def answer(self, text: Optional[str]) -> None:
        """Note the hits the final answer links to."""
        for match in ENTITY_LINK.finditer(text or ""):
            uid = uid_from_link(match.group(1))
            if uid is None:
                continue
            for search in self._searches:
                if search.hit(uid) is not None and uid not in search.linked:
                    search.linked.append(uid)

    def records(self, turn_id: str, now: Optional[datetime] = None) -> List[Dict[str, Any]]:
        """One record per search, in the order they were made."""
        moment = now or datetime.now(timezone.utc)
        ts = moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        return [search.record(turn_id, ts) for search in self._searches]
