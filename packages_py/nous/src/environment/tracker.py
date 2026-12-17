"""Tracks what the user has loaded, and what changed since we last looked.

Two sources, on purpose:

  * The **event stream**. Portal forwards Aperture's whole change stream to the
    `env:<id>` room, which the session is already joined to. This is what makes
    the picture live.
  * A **reconcile against Aperture each turn**. The stream is an accelerator,
    not the source of truth: events missed during a reconnect would otherwise
    leave the picture quietly wrong forever, and quietly wrong is worse than
    stale. Reconciling makes a dropped event self-healing.

Events arrive wrapped — Portal forwards them as `{payload: {...}}` — so the
handlers unwrap before reading.

Since #995 the tracker holds the facts themselves, distilled, rather than only
their UIDs: the environment is the agent's working memory, and a working memory
it can count but not read is not one. Changes also carry an `origin`, so the
agent can tell what it did from what the user did.
"""

import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set

from .diff import EnvironmentDiff, _Batch, characterize
from .projection import distill_all, render
from ..uids import uid_order

logger = logging.getLogger(__name__)

# Portal's forwarded event names (PortalSystemEvents).
LOADED_FACTS = "system:loadedFacts"
UNLOADED_FACTS = "system:unloadedFacts"
SELECTED_ENTITY = "system:selectedEntity"
SELECTED_NONE = "system:selectedNone"
SELECTED_FACT = "system:selectedFact"
DESELECTED_FACT = "system:deselectedFact"
ENTITY_RENAMED = "entity:renamed"
FACT_UPDATED = "fact:updated"

# Change records are kept only to serve diffs; a long-running session would
# otherwise accumulate them forever.
MAX_CHANGES = 1000


@dataclass
class _Change:
    seq: int
    kind: str
    detail: Dict[str, Any] = field(default_factory=dict)


class EnvironmentTracker:
    """The user's loaded graph, as best we know it."""

    def __init__(self, environment_id: Optional[str] = None):
        self.environment_id = environment_id
        # uid -> distilled fact. Keyed rather than a list so an unload is a
        # pop and a reconcile is a rebuild.
        self.facts: Dict[str, Dict[str, Any]] = {}
        self.selected_entity_uid: Optional[str] = None
        self.selected_fact_uid: Optional[str] = None

        self._changes: List[_Change] = []
        self._seq = 0

    @property
    def fact_uids(self) -> Set[str]:
        """What is loaded, by UID. Kept for callers that only need the set."""
        return set(self.facts)

    # -- subscription -------------------------------------------------------

    def subscribe(self, session) -> None:
        """Attach to a Portal session's event stream.

        Portal joined the socket to `env:<id>` during auth and forwards the
        Aperture change stream there, so there is nothing to subscribe to
        upstream — only handlers to hang off the socket.
        """
        session.on(LOADED_FACTS, self._on_loaded)
        session.on(UNLOADED_FACTS, self._on_unloaded)
        session.on(SELECTED_ENTITY, self._on_entity_selected)
        session.on(SELECTED_NONE, self._on_entity_deselected)
        session.on(SELECTED_FACT, self._on_fact_selected)
        session.on(DESELECTED_FACT, self._on_fact_deselected)
        session.on(ENTITY_RENAMED, self._on_renamed)
        session.on(FACT_UPDATED, self._on_fact_updated)

    # -- handlers -----------------------------------------------------------

    @staticmethod
    def _unwrap(message: Any) -> Dict[str, Any]:
        """The event body, however Portal wrapped it.

        Aperture's events are forwarded as `{payload: {...}}`; the gateway's
        own broadcasts (rename, fact update) as `{data: {...}}`, which is what
        Viewfinder unwraps. Tolerate a bare body too.
        """
        if isinstance(message, dict):
            for key in ("payload", "data"):
                inner = message.get(key)
                if isinstance(inner, dict):
                    return inner
            return message
        return {}

    def _record(self, kind: str, **detail) -> None:
        self._seq += 1
        self._changes.append(_Change(self._seq, kind, detail))
        if len(self._changes) > MAX_CHANGES:
            del self._changes[: len(self._changes) - MAX_CHANGES]

    async def _on_loaded(self, message: Any) -> None:
        body = self._unwrap(message)
        raw = body.get("facts") or []
        distilled = distill_all(raw)

        uids = []
        for fact in distilled:
            uid = fact.get("fact_uid")
            if uid is None:
                continue
            self.facts[uid] = fact
            uids.append(uid)

        # UIDs, not bodies. The diff resolves them from `self.facts` when it
        # runs. Records are capped by count and never pruned on read, so a long
        # session can hold MAX_CHANGES of them — carrying a cone's worth of
        # bodies in each would be hundreds of megabytes.
        self._record(
            "loaded",
            uids=uids,
            description=characterize(raw),
            origin=body.get("origin"),
        )

    async def _on_unloaded(self, message: Any) -> None:
        body = self._unwrap(message)
        uids = body.get("factUids") or []

        # Bodies here, unlike loads: these facts are leaving, so by the time
        # the diff runs there is nowhere left to resolve them from.
        removed = [self.facts.pop(uid) for uid in uids if uid in self.facts]

        self._record(
            "unloaded",
            facts=removed,
            count=len(removed) or len(uids),
            origin=body.get("origin"),
        )

    async def _on_entity_selected(self, message: Any) -> None:
        body = self._unwrap(message)
        # Aperture sends `uid`. `entityUid` was what this read first, and it
        # never matched: every live selection landed as None, unnoticed only
        # because the recovery offset crashed the handler before it got here.
        self.selected_entity_uid = body.get("uid", body.get("entityUid"))
        self._record(
            "selected_entity",
            uid=self.selected_entity_uid,
            origin=body.get("origin"),
        )

    async def _on_entity_deselected(self, message: Any) -> None:
        body = self._unwrap(message)
        self.selected_entity_uid = None
        self._record("deselected_entity", origin=body.get("origin"))

    async def _on_fact_selected(self, message: Any) -> None:
        body = self._unwrap(message)
        # Aperture sends `uid`, as for an entity selection.
        self.selected_fact_uid = (
            body.get("uid") or body.get("factUid") or body.get("fact_uid")
        )
        self._record(
            "selected_fact",
            uid=self.selected_fact_uid,
            origin=body.get("origin"),
        )

    async def _on_fact_deselected(self, message: Any) -> None:
        body = self._unwrap(message)
        self.selected_fact_uid = None
        self._record("deselected_fact", origin=body.get("origin"))

    async def _on_renamed(self, message: Any) -> None:
        body = self._unwrap(message)
        # Portal broadcasts `{data: {entity_uid, new_name}}`.
        name = (
            body.get("new_name")
            or body.get("name")
            or body.get("newName")
            or str(body.get("entity_uid", body.get("uid", "?")))
        )
        self._record("renamed", name=name, origin=body.get("origin"))

    async def _on_fact_updated(self, message: Any) -> None:
        body = self._unwrap(message)
        self._record("fact_updated", origin=body.get("origin"))

    # -- reconcile ----------------------------------------------------------

    async def reconcile(self, rest, jwt: str) -> bool:
        """Re-read the environment from Aperture, through Portal.

        Returns whether the authoritative state differed from ours — i.e.
        whether an event went missing. Called each turn, so a reconnect that
        dropped events heals instead of diverging silently.
        """
        body = await rest.get("/environment/retrieve", jwt)
        env = body.get("environment") if isinstance(body, dict) else None
        if env is None:
            env = body if isinstance(body, dict) else {}

        facts = env.get("facts") or []
        distilled = {
            f["fact_uid"]: f
            for f in distill_all(facts)
            if f.get("fact_uid") is not None
        }
        authoritative = set(distilled)
        known = set(self.facts)

        missed_uids = authoritative - known
        stale_uids = known - authoritative
        drifted = bool(missed_uids or stale_uids)

        if drifted:
            logger.info(
                "Environment reconcile corrected drift: %d missed, %d stale",
                len(missed_uids),
                len(stale_uids),
            )
            # Record what the reconcile healed, so it shows up in the next
            # diff. Without this the correction is SILENT: the fact set is
            # fixed but the caller is told "no changes", which is the exact
            # quietly-wrong failure reconciling exists to prevent. It also
            # matters when the event stream is down — reconcile is then the
            # only thing that notices anything happened at all.
            #
            # Characterized from the reconciled facts rather than counted,
            # so a healed cone still reads as "subtypes of 'X'".
            if missed_uids:
                recovered = [
                    f for f in facts if isinstance(f, dict)
                    and f.get("fact_uid") in missed_uids
                ]
                # Recorded BEFORE the rebuild below, but resolved from
                # `self.facts` at diff time — which the rebuild is about to
                # populate. Order matters only in that both must happen.
                self._record(
                    "loaded",
                    uids=sorted(missed_uids, key=uid_order),
                    description=characterize(recovered),
                    # A reconcile heals a gap in the stream; nobody caused it
                    # now, and attributing it to either party would be a guess.
                    origin=None,
                )
            if stale_uids:
                self._record(
                    "unloaded",
                    facts=[self.facts[uid] for uid in stale_uids],
                    count=len(stale_uids),
                    origin=None,
                )

        self.facts = distilled
        if env.get("id") is not None:
            self.environment_id = str(env["id"])

        # Both spellings. Portal answers this route in camelCase
        # (`selectedEntityId`), while the snake_case form was what #988 looked
        # for — so reconcile never recovered the selection at all. It healed
        # facts and silently left the selection wherever the event stream had
        # last put it, which defeats the point on the one path that matters:
        # a selection event missed during a reconnect would never be repaired,
        # and "what is this?" would answer about the wrong entity.
        for key in ("selectedEntityId", "selected_entity_id"):
            if key in env:
                self.selected_entity_uid = env.get(key)
                break

        for key in ("selectedFactId", "selected_fact_id"):
            if key in env:
                self.selected_fact_uid = env.get(key)
                break

        return drifted

    # -- diffs --------------------------------------------------------------

    def checkpoint(self) -> int:
        """A marker to ask for changes 'since' later."""
        return self._seq

    def diff_since(self, marker: int = 0) -> EnvironmentDiff:
        diff = EnvironmentDiff(total_facts=len(self.facts))

        for change in self._changes:
            if change.seq <= marker:
                continue
            kind, detail = change.kind, change.detail
            origin = detail.get("origin")

            if kind == "loaded":
                # Resolved now, from what is currently loaded. A fact loaded
                # and then unloaded inside the same window resolves to nothing
                # and drops out, which is the right net answer: it is not there.
                facts = [
                    self.facts[uid]
                    for uid in detail.get("uids", [])
                    if uid in self.facts
                ]
                if facts:
                    diff.loaded.append(
                        _Batch(
                            facts=facts,
                            description=detail.get("description"),
                            origin=origin,
                        )
                    )
            elif kind == "unloaded":
                facts = detail.get("facts") or []
                if facts:
                    diff.unloaded.append(_Batch(facts=facts, origin=origin))
            elif kind == "selected_entity":
                diff.selected_entity = detail.get("uid")
                diff.selected_entity_origin = origin
                diff.deselected_entity = False
            elif kind == "deselected_entity":
                diff.selected_entity = None
                diff.deselected_entity = True
            elif kind == "selected_fact":
                diff.selected_fact = detail.get("uid")
                diff.selected_fact_origin = origin
                diff.deselected_fact = False
            elif kind == "deselected_fact":
                diff.selected_fact = None
                diff.deselected_fact = True
            elif kind == "renamed":
                diff.renamed.append(detail.get("name", "?"))
            elif kind == "fact_updated":
                diff.updated_facts += 1

        return diff

    # -- contents ------------------------------------------------------------

    def render_contents(self) -> str:
        """The whole environment, as the agent reads it at conversation start.

        Not a diff: the baseline the diffs are relative to. `EnvironmentTracker`
        already worked this way for state — reconcile gives everything, events
        give deltas — and #995 simply extends it to what the agent is told.
        """
        if not self.facts:
            return "The user's environment is empty — nothing is loaded."

        lines = [f"{len(self.facts)} facts are loaded:"]
        lines.extend(f"  {render(f)}" for f in self.facts.values())
        return "\n".join(lines)
