"""Literal environment changes.

**This reverses #988/#989's rule, deliberately.** That rule was "summarized,
never enumerated": a cone load adds hundreds of facts, so the useful rendering
was

    +312 facts (subtypes of 'physical object')

and never the rows. It was right while the environment was the *user's view*
that the agent described from outside. It is wrong now that the environment is
the agent's **working memory** (ADR-027): a working memory you can count but
not read is not one, and an agent that has just loaded something has to be able
to reason over what it loaded.

So a diff carries the facts themselves, in the distilled shape. The
characterization survives as a **lead-in label** above the rows — ten tokens
that let the agent skim a bulk load — rather than as a replacement for them.

There is no size cap. A cone can still be thousands of facts, and the guard
against that is doctrine in the tool descriptions, not a limit here: a cap
would make legitimate taxonomy work impossible, and the failure it prevents is
a degraded conversation rather than a disclosure or a data loss.
"""

from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from .projection import render

# Relation UIDs that carry enough meaning to name a bulk load.
SPECIALIZATION = "1146"
CLASSIFICATION = "1225"

# Two forms per relation: one naming a single target, one for when the batch
# spans many. A subtypes CONE is the second case — each fact is
# `child > 1146 > its own parent`, so the parents differ all the way down and
# no single target dominates. Without the second form that produces a dangling
# "subtypes of", which is exactly the phrasing a live cone load produced.
_REL_PHRASING = {
    SPECIALIZATION: ("subtypes of", "a subtype hierarchy"),
    CLASSIFICATION: ("instances of", "classifications"),
}


def characterize(facts: List[Dict[str, Any]]) -> Optional[str]:
    """Describe a batch of facts in a few words, or None if it has no shape.

    Bulk loads in this system are overwhelmingly one shape — a cone, a
    hierarchy, a classification set — so naming the dominant relation and its
    right-hand object recovers the actual gesture ("they expanded physical
    object") from an undifferentiated pile of rows.

    Returns **None** rather than a bare count when no shape dominates: the
    caller already knows the count, and "+34 facts (34 facts)" is worse than
    "+34 facts".
    """
    if not facts:
        return None

    rel_counts = Counter(
        f.get("rel_type_uid") for f in facts if f.get("rel_type_uid") is not None
    )
    if not rel_counts:
        return None

    rel_uid, rel_n = rel_counts.most_common(1)[0]
    # Only claim a shape when it actually dominates; a mixed batch described by
    # its plurality would mislead more than a plain count.
    if rel_n < len(facts) * 0.6:
        return None

    matching = [f for f in facts if f.get("rel_type_uid") == rel_uid]
    rh_names = Counter(
        f.get("rh_object_name") for f in matching if f.get("rh_object_name")
    )
    rel_name = next(
        (f.get("rel_type_name") for f in matching if f.get("rel_type_name")), None
    )
    targeted, untargeted = _REL_PHRASING.get(
        rel_uid, (rel_name or f"relation {rel_uid}", rel_name or f"relation {rel_uid}")
    )

    if rh_names:
        target, target_n = rh_names.most_common(1)[0]
        if target_n >= rel_n * 0.6:
            return f"{targeted} '{target}'"

    return untargeted


# How many entities a batch summary names before it just counts the rest.
_MAX_NAMED = 5


def _about(facts: List[Dict[str, Any]]) -> str:
    """ " about A (uid), B (uid) and 3 more", or "" when the facts name nothing."""
    seen = set()
    named: List[str] = []
    for fact in facts:
        for side in ("lh", "rh"):
            uid = fact.get(f"{side}_object_uid")
            if uid is None or uid in seen:
                continue
            seen.add(uid)
            named.append(f"{fact.get(f'{side}_object_name')} ({uid})")
    if not named:
        return ""
    text = ", ".join(named[:_MAX_NAMED])
    if len(named) > _MAX_NAMED:
        text += f" and {len(named) - _MAX_NAMED} more"
    return f" about {text}"


@dataclass
class _Batch:
    """One load or unload, with who caused it."""

    facts: List[Dict[str, Any]] = field(default_factory=list)
    description: Optional[str] = None
    origin: Optional[str] = None

    @property
    def by_agent(self) -> bool:
        return self.origin == "agent"


def _who(origin: Optional[str], done: str, what: str, plural: bool = True) -> str:
    """ "You loaded 3 facts", "The user loaded 3 facts", or, with no origin,
    "3 facts were loaded, by whom is not recorded".

    Three ways, not two. Portal stamps "agent" on the agent's routes and
    "user" on Viewfinder's; a change with neither — a reconcile repairing a
    gap in the event stream, an eviction because a fact was deleted from the
    graph — has no actor to name, and naming one would put words in someone's
    mouth.
    """
    if origin == "agent":
        return f"You {done} {what}"
    if origin == "user":
        return f"The user {done} {what}"
    sentence = f"{what} {'were' if plural else 'was'} {done}, by whom is not recorded"
    return sentence[:1].upper() + sentence[1:]


@dataclass
class EnvironmentDiff:
    """What changed in the user's environment since a checkpoint."""

    loaded: List[_Batch] = field(default_factory=list)
    unloaded: List[_Batch] = field(default_factory=list)
    selected_entity: Optional[str] = None
    selected_entity_origin: Optional[str] = None
    deselected_entity: bool = False
    selected_fact: Optional[str] = None
    selected_fact_origin: Optional[str] = None
    deselected_fact: bool = False
    renamed: List[str] = field(default_factory=list)
    updated_facts: int = 0
    total_facts: int = 0

    @property
    def selected_entity_by_agent(self) -> bool:
        return self.selected_entity_origin == "agent"

    @property
    def selected_fact_by_agent(self) -> bool:
        return self.selected_fact_origin == "agent"

    @property
    def facts_loaded(self) -> int:
        return sum(len(b.facts) for b in self.loaded)

    @property
    def facts_unloaded(self) -> int:
        return sum(len(b.facts) for b in self.unloaded)

    @property
    def empty(self) -> bool:
        return not (
            self.loaded
            or self.unloaded
            or self.selected_entity is not None
            or self.deselected_entity
            or self.selected_fact is not None
            or self.deselected_fact
            or self.renamed
            or self.updated_facts
        )

    def summary(self) -> str:
        """One line. For logs and for the rare caller that wants only scale."""
        if self.empty:
            return "No changes to the environment."

        parts: List[str] = []
        if self.facts_loaded:
            what = "; ".join(b.description for b in self.loaded if b.description)
            parts.append(
                f"+{self.facts_loaded} facts ({what})"
                if what
                else f"+{self.facts_loaded} facts"
            )
        if self.facts_unloaded:
            parts.append(f"-{self.facts_unloaded} facts")
        if self.selected_entity is not None:
            parts.append(f"selected entity {self.selected_entity}")
        elif self.deselected_entity:
            parts.append("cleared entity selection")
        if self.selected_fact is not None:
            parts.append(f"selected fact {self.selected_fact}")
        elif self.deselected_fact:
            parts.append("cleared fact selection")
        if self.renamed:
            parts.append(f"renamed {', '.join(self.renamed)}")
        if self.updated_facts:
            parts.append(f"{self.updated_facts} facts edited")

        return f"{'; '.join(parts)}. {self.total_facts} facts loaded in total."

    def render(self, enumerate_facts: bool = True) -> str:
        """The diff as the agent reads it: labelled, attributed, enumerated.

        Attribution leads each batch because the agent must not report its own
        loads back to the user as though the user had made them — it is one of
        #995's acceptance criteria, and the model can only honour it if the
        distinction reaches it.

        `enumerate_facts=False` names what each batch was about instead of
        listing its rows. For when the full current contents are shown
        alongside: there the diff's job is only to say who changed what, and
        the rows would be a second copy of what is already on the page.
        """
        if self.empty:
            return "No changes to the environment."

        lines: List[str] = []

        for batch in self.loaded:
            label = f" ({batch.description})" if batch.description else ""
            what = f"{len(batch.facts)} facts{label}"
            if enumerate_facts:
                lines.append(f"{_who(batch.origin, 'loaded', what)}:")
                lines.extend(f"  {render(f)}" for f in batch.facts)
            else:
                lines.append(f"{_who(batch.origin, 'loaded', what)}{_about(batch.facts)}.")

        for batch in self.unloaded:
            what = f"{len(batch.facts)} facts"
            if enumerate_facts:
                lines.append(f"{_who(batch.origin, 'unloaded', what)}:")
                lines.extend(f"  {render(f)}" for f in batch.facts)
            else:
                lines.append(f"{_who(batch.origin, 'unloaded', what)}{_about(batch.facts)}.")

        if self.selected_entity is not None:
            lines.append(
                f"{_who(self.selected_entity_origin, 'selected', f'entity {self.selected_entity}', plural=False)}."
            )
        elif self.deselected_entity:
            lines.append("The entity selection was cleared.")

        if self.selected_fact is not None:
            lines.append(
                f"{_who(self.selected_fact_origin, 'selected', f'fact {self.selected_fact}', plural=False)}."
            )
        elif self.deselected_fact:
            lines.append("The fact selection was cleared.")

        if self.renamed:
            lines.append(f"Renamed: {', '.join(self.renamed)}.")
        if self.updated_facts:
            lines.append(f"{self.updated_facts} facts were edited.")

        lines.append(f"{self.total_facts} facts loaded in total.")
        return "\n".join(lines)
