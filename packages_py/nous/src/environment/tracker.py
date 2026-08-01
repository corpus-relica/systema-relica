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
"""

import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set

from .diff import EnvironmentDiff, characterize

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
        self.fact_uids: Set[int] = set()
        self.selected_entity_uid: Optional[int] = None
        self.selected_fact_uid: Optional[int] = None

        self._changes: List[_Change] = []
        self._seq = 0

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
        """Portal forwards as `{payload: {...}}`; tolerate a bare body too."""
        if isinstance(message, dict):
            inner = message.get("payload")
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
        facts = body.get("facts") or []
        uids = [f.get("fact_uid") for f in facts if f.get("fact_uid") is not None]
        self.fact_uids.update(uids)
        self._record(
            "loaded", count=len(facts), description=characterize(facts)
        )

    async def _on_unloaded(self, message: Any) -> None:
        body = self._unwrap(message)
        uids = body.get("factUids") or []
        removed = [u for u in uids if u in self.fact_uids]
        self.fact_uids.difference_update(uids)
        self._record("unloaded", count=len(removed) or len(uids))

    async def _on_entity_selected(self, message: Any) -> None:
        body = self._unwrap(message)
        self.selected_entity_uid = body.get("entityUid")
        self._record("selected_entity", uid=self.selected_entity_uid)

    async def _on_entity_deselected(self, message: Any) -> None:
        self.selected_entity_uid = None
        self._record("deselected_entity")

    async def _on_fact_selected(self, message: Any) -> None:
        body = self._unwrap(message)
        self.selected_fact_uid = body.get("factUid") or body.get("fact_uid")
        self._record("selected_fact", uid=self.selected_fact_uid)

    async def _on_fact_deselected(self, message: Any) -> None:
        self.selected_fact_uid = None
        self._record("deselected_fact")

    async def _on_renamed(self, message: Any) -> None:
        body = self._unwrap(message)
        name = body.get("name") or body.get("newName") or str(body.get("uid", "?"))
        self._record("renamed", name=name)

    async def _on_fact_updated(self, message: Any) -> None:
        self._record("fact_updated")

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
        authoritative = {
            f.get("fact_uid") for f in facts if f.get("fact_uid") is not None
        }

        missed_uids = authoritative - self.fact_uids
        stale_uids = self.fact_uids - authoritative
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
                    f for f in facts if f.get("fact_uid") in missed_uids
                ]
                self._record(
                    "loaded",
                    count=len(missed_uids),
                    description=characterize(recovered),
                )
            if stale_uids:
                self._record("unloaded", count=len(stale_uids))

        self.fact_uids = authoritative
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
        diff = EnvironmentDiff(total_facts=len(self.fact_uids))

        for change in self._changes:
            if change.seq <= marker:
                continue
            kind, detail = change.kind, change.detail

            if kind == "loaded":
                diff.facts_loaded += detail.get("count", 0)
                description = detail.get("description")
                if description and description not in diff.load_descriptions:
                    diff.load_descriptions.append(description)
            elif kind == "unloaded":
                diff.facts_unloaded += detail.get("count", 0)
            elif kind == "selected_entity":
                diff.selected_entity = detail.get("uid")
                diff.deselected_entity = False
            elif kind == "deselected_entity":
                diff.selected_entity = None
                diff.deselected_entity = True
            elif kind == "selected_fact":
                diff.selected_fact = detail.get("uid")
                diff.deselected_fact = False
            elif kind == "deselected_fact":
                diff.selected_fact = None
                diff.deselected_fact = True
            elif kind == "renamed":
                diff.renamed.append(detail.get("name", "?"))
            elif kind == "fact_updated":
                diff.updated_facts += 1

        return diff
