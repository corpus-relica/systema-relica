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

`compact_fact` is the wider shape a READ is shown in (#1087). It lives here too,
so the read tools (`src/tools/`) can size their pages with it without importing
from `src/agent/`, which imports them (#999).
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


# Columns kept beyond the triple, and only when they hold something. Everything
# else on a fact row is bookkeeping (timestamps, approval status, cardinalities,
# language, successor) or scope the agent cannot act on (collection), or
# personal data it has no use for (author).
MEANINGFUL_FIELDS = (
    "partial_definition",
    "full_definition",
    "uom_uid",
    "uom_name",
    "lh_role_uid",
    "lh_role_name",
    "rh_role_uid",
    "rh_role_name",
    "validity_context_uid",
    "validity_context_name",
    "intention",
    "remarks",
)


def distill(fact: Any) -> Optional[Dict[str, Any]]:
    """Project one raw fact row, or None if it is not one."""
    if not isinstance(fact, dict):
        return None
    return {field: fact.get(field) for field in FACT_FIELDS}


def distill_all(facts: Iterable[Any]) -> List[Dict[str, Any]]:
    """Project a batch, dropping anything that is not a fact row."""
    return [d for d in (distill(f) for f in facts or []) if d is not None]


def compact_fact(row: Dict[str, Any]) -> Dict[str, Any]:
    """One fact row cut to the triple plus whatever optional meaning it has.

    Wider than `distill`: it is what the model is shown of a fact it READ, where
    a definition or a unit is often the point of the read (#1087). The tools
    use it to size their pages the way the model will see them (#999).
    """
    fact = {field: row.get(field) for field in FACT_FIELDS}

    for field in MEANINGFUL_FIELDS:
        value = row.get(field)
        if value is None or value == "":
            continue
        # A full definition identical to the partial one is the same text twice.
        if field == "full_definition" and value == row.get("partial_definition"):
            continue
        fact[field] = value

    return fact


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
