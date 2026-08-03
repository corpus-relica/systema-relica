"""The distilled shape of an environment fact.

A raw fact row from Portal carries 36 columns — validity contexts, role slots,
approval status, timestamps, denormalized names for all of it. Seven of them
say what the fact means. At roughly 200 bytes against 1.3 KB, the projection is
what makes it affordable to put the environment's actual contents in the
agent's context rather than a description of them (ADR-027 §4).

One definition, used by the tool that reads the environment, the tracker that
follows it, and the diffs that report it — three places that must agree on what
"the environment's contents" are, or the agent is told one shape and hands back
another.
"""

from typing import Any, Dict, Iterable, List, Optional

FACT_FIELDS = (
    "fact_uid",
    "lh_object_uid",
    "lh_object_name",
    "rel_type_uid",
    "rel_type_name",
    "rh_object_uid",
    "rh_object_name",
)


def distill(fact: Any) -> Optional[Dict[str, Any]]:
    """Project one raw fact row, or None if it is not one."""
    if not isinstance(fact, dict):
        return None
    return {field: fact.get(field) for field in FACT_FIELDS}


def distill_all(facts: Iterable[Any]) -> List[Dict[str, Any]]:
    """Project a batch, dropping anything that is not a fact row."""
    return [d for d in (distill(f) for f in facts or []) if d is not None]


def render(fact: Dict[str, Any]) -> str:
    """One fact as a line an agent can read.

    Names with UIDs beside them, because the agent needs the name to reason
    and the UID to act, and asking it to fetch one from the other is a tool
    call it should not have to make.
    """
    return (
        f"{fact.get('lh_object_name')} ({fact.get('lh_object_uid')}) "
        f"> {fact.get('rel_type_name')} ({fact.get('rel_type_uid')}) "
        f"> {fact.get('rh_object_name')} ({fact.get('rh_object_uid')})"
        f"  [fact {fact.get('fact_uid')}]"
    )
