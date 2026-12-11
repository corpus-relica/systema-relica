"""Values the prompt needs that only the live graph can supply.

Some of what an agent must know is **seed-allocated** — it changes whenever the
corpus is reseeded. Hardcoding those is a well-documented way to ship an agent
that is confidently wrong: `PROJECT_LORE.md` is full of UIDs that went stale
exactly this way, and `CATEGORY_ROOTS` in `config.py` still carried
`# TODO: Verify` placeholders years after being written. The graph describes
itself, so the prompt may as well be derived from it.

**Timing is forced by ADR-026.** NOUS holds no credential of its own — every
read happens on behalf of a user. At process start there is therefore nothing
to read *with*, and "derive at startup" is not implementable as written.
Derivation happens on the first turn that carries a credential and is cached
for the process lifetime.

Failure is never fatal. A grounding lookup that does not work degrades to the
built-in constants and logs; refusing to answer a user's question because a
prompt decoration could not be resolved would trade a small inaccuracy for a
total outage.
"""

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from ..tools import ToolContext, ToolRegistry

logger = logging.getLogger(__name__)

# The quintessential roots. These are **library** UIDs, not seed-allocated —
# they are stable across reseeds, which is why they can be constants at all.
# Their NAMES are still read back from the graph: if a root has been renamed
# (or the UID no longer means what we claim), a prompt asserting otherwise
# teaches the model something false, and it is better to find that out here
# than in an answer.
# UIDs are text (#36): Portal answers "730044", never 730044, so a number key
# here would match nothing and the corrections would silently never appear.
QUINTESSENTIAL_ROOTS: Dict[str, str] = {
    "730044": "physical object",
    "790229": "aspect",
    "193671": "occurrence",
    "160170": "role",
    "2850": "relation",
    "790123": "state",
    "970002": "information",
}

# How the method-definition kind is identified, matching how Archivist's own
# MethodRegistry resolves it: the kind named "Relica method definition" that
# specializes 911621 "method". Its UID is seed-allocated and genuinely moves
# between reseeds — the value in the lore glossary is already stale against the
# live graph, which is the whole reason this module exists.
METHOD_DEF_KIND_NAME = "Relica method definition"
METHOD_KIND_UID = "911621"
SPECIALIZATION = "1146"


@dataclass
class GraphGrounding:
    """What the graph told us about itself."""

    method_definition_kind_uid: Optional[str] = None
    root_names: Dict[str, str] = field(default_factory=dict)
    discrepancies: List[str] = field(default_factory=list)

    def render(self) -> str:
        """The prompt fragment, or empty when there is nothing worth saying."""
        lines: List[str] = []

        if self.method_definition_kind_uid:
            lines.append(
                f"- The kind that classifies method definitions is "
                f"**{self.method_definition_kind_uid}** "
                f"(\"{METHOD_DEF_KIND_NAME}\"). This UID is specific to the "
                f"corpus currently loaded."
            )

        renamed = [
            f"{uid} is named \"{self.root_names[uid]}\" (not \"{expected}\")"
            for uid, expected in QUINTESSENTIAL_ROOTS.items()
            if uid in self.root_names and self.root_names[uid] != expected
        ]
        if renamed:
            lines.append(
                "- Corrections to the category roots above: " + "; ".join(renamed)
            )

        if not lines:
            return ""

        return "# This corpus\n\n" + "\n".join(lines)


class GroundingResolver:
    """Resolves grounding once, on the first credentialed turn.

    Cached process-wide rather than per user: these are properties of the
    corpus, not of who is asking. The values sit in the ontology library, which
    every user can see, so one user's lookup is not leaking anything into
    another user's turn — unlike anything read from a *user's* own collections,
    which must never be shared this way.
    """

    def __init__(self):
        self._grounding: Optional[GraphGrounding] = None
        self._lock = asyncio.Lock()

    @property
    def resolved(self) -> bool:
        return self._grounding is not None

    async def get(self, registry: ToolRegistry, ctx: ToolContext) -> GraphGrounding:
        if self._grounding is not None:
            return self._grounding

        async with self._lock:
            # Re-check: several first turns can race here, and paying for the
            # lookup once is the entire point.
            if self._grounding is None:
                self._grounding = await self._resolve(registry, ctx)

        return self._grounding

    async def _resolve(
        self, registry: ToolRegistry, ctx: ToolContext
    ) -> GraphGrounding:
        grounding = GraphGrounding()

        try:
            grounding.method_definition_kind_uid = await self._method_def_kind(
                registry, ctx
            )
        except Exception as exc:
            logger.warning("Could not resolve the method-definition kind: %s", exc)
            grounding.discrepancies.append(f"method-definition kind unresolved: {exc}")

        for uid, expected in QUINTESSENTIAL_ROOTS.items():
            try:
                name = await self._name_of(registry, ctx, uid)
            except Exception as exc:
                logger.warning("Could not resolve root %s: %s", uid, exc)
                continue

            if name is None:
                # A root that resolves to nothing is a much louder signal than
                # a renamed one: either the corpus is not seeded as expected or
                # this user cannot see the ontology library at all.
                message = f"root {uid} ({expected}) did not resolve"
                logger.warning(message)
                grounding.discrepancies.append(message)
                continue

            grounding.root_names[uid] = name
            if name != expected:
                message = f"root {uid} is named {name!r}, prompt says {expected!r}"
                logger.warning(message)
                grounding.discrepancies.append(message)

        logger.info(
            "Graph grounding resolved (method-def kind=%s, %d/%d roots named, "
            "%d discrepancies)",
            grounding.method_definition_kind_uid,
            len(grounding.root_names),
            len(QUINTESSENTIAL_ROOTS),
            len(grounding.discrepancies),
        )
        return grounding

    @staticmethod
    async def _method_def_kind(
        registry: ToolRegistry, ctx: ToolContext
    ) -> Optional[str]:
        result = await registry.invoke(
            "search_text", ctx, {"searchTerm": METHOD_DEF_KIND_NAME}
        )

        for hit in _hits_of(result):
            # Matched exactly rather than by name alone: search is fuzzy
            # (typos too, #1208), and a near-miss here would point the whole
            # method vocabulary at the wrong kind.
            if (
                hit.get("name") == METHOD_DEF_KIND_NAME
                and hit.get("nature") == "kind"
                and any(
                    parent.get("uid") == METHOD_KIND_UID
                    and parent.get("via") == SPECIALIZATION
                    for parent in hit.get("parents") or []
                    if isinstance(parent, dict)
                )
            ):
                return hit.get("uid")

        return None

    @staticmethod
    async def _name_of(
        registry: ToolRegistry, ctx: ToolContext, uid: str
    ) -> Optional[str]:
        # search_by_uid: it names the one entity asked about.
        result = await registry.invoke("search_by_uid", ctx, {"uid": uid})

        for fact in _facts_of(result):
            if fact.get("lh_object_uid") == uid and fact.get("lh_object_name"):
                return fact["lh_object_name"]

        return None


def _hits_of(result: Any) -> List[Dict[str, Any]]:
    """The hits of a `search_text` answer (`search:hybrid`'s `{hits: [...]}`)."""
    hits = result.get("hits") if isinstance(result, dict) else None
    if not isinstance(hits, list):
        return []
    return [hit for hit in hits if isinstance(hit, dict)]


def _facts_of(result: Any) -> List[Dict[str, Any]]:
    """Dig the fact rows out of a Portal read.

    Portal is not uniform about this: `search_by_uid` answers
    `{entity: {facts: [...]}}`, other reads `{facts: [...]}`.
    Tolerating both here keeps the shape-guessing in one place instead of
    scattered through every caller.
    """
    if isinstance(result, list):
        return [row for row in result if isinstance(row, dict)]

    if not isinstance(result, dict):
        return []

    for key in ("facts", "entity", "data"):
        value = result.get(key)
        if isinstance(value, list):
            return [row for row in value if isinstance(row, dict)]
        if isinstance(value, dict):
            nested = _facts_of(value)
            if nested:
                return nested

    return []


# One resolver for the process — the corpus does not differ per user.
grounding_resolver = GroundingResolver()
