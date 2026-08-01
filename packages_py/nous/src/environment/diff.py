"""Summarized environment changes.

The rule the issue sets is **summarized, never enumerated**: a cone load adds
hundreds of facts, and the useful rendering is

    +312 facts (subtypes of 'physical object')

not three hundred rows. So a diff carries counts and a characterization of what
moved, and deliberately does not carry the facts themselves — anything wanting
the detail can read the graph directly, which is what the tools are for.
"""

from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

# Relation UIDs that carry enough meaning to name a bulk load.
SPECIALIZATION = 1146
CLASSIFICATION = 1225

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
    right-hand object recovers the user's actual gesture ("they expanded
    physical object") from an undifferentiated pile of rows.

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


@dataclass
class EnvironmentDiff:
    """What changed in the user's environment since a checkpoint."""

    facts_loaded: int = 0
    facts_unloaded: int = 0
    load_descriptions: List[str] = field(default_factory=list)
    selected_entity: Optional[int] = None
    deselected_entity: bool = False
    selected_fact: Optional[int] = None
    deselected_fact: bool = False
    renamed: List[str] = field(default_factory=list)
    updated_facts: int = 0
    total_facts: int = 0

    @property
    def empty(self) -> bool:
        return not (
            self.facts_loaded
            or self.facts_unloaded
            or self.selected_entity is not None
            or self.deselected_entity
            or self.selected_fact is not None
            or self.deselected_fact
            or self.renamed
            or self.updated_facts
        )

    def summary(self) -> str:
        """One line, suitable for dropping into an agent's context."""
        if self.empty:
            return "No changes to the environment."

        parts: List[str] = []

        if self.facts_loaded:
            what = "; ".join(self.load_descriptions) if self.load_descriptions else ""
            parts.append(
                f"+{self.facts_loaded} facts ({what})" if what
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
