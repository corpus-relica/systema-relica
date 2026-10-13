"""The curated read tool layer.

Twelve tools: a core that covers the ordinary traversal path, plus GEL as the
escape hatch for anything the core does not reach. Every one goes through
Portal on the caller's credential, so every one is collection-scoped
server-side.

Deliberately NOT here:
  * `get_kind_model` / `get_individual_model` — `get_model` auto-detects, and
    two near-duplicates cost the agent a decision it cannot make well.
  * `get_subtypes` — the cone covers it.
  * every write, and method invocation including dry-run. #982 is read-only.

Output is Portal's JSON, unshaped. The right summarization depends on an
agent's context budget, which #989 defines — shaping it here would mean
guessing now and again later.

Descriptions are written for an LLM deciding which tool to reach for, so they
say when to use a tool rather than merely what it wraps. `relica-mcp` was the
reference for endpoint mapping; its 2KB description cap is a Claude Code client
constraint that does not apply here.
"""

import json
from typing import Any, Dict, List, Optional

from .registry import ToolContext, ToolRegistry, UID_PARAM, tool

# --------------------------------------------------------------------------
# Finding things
# --------------------------------------------------------------------------


# A search's hit count unless the agent asks, and the most it may ask for
# (#1208): Portal allows 100, but each hit costs context on every later turn.
SEARCH_DEFAULT_LIMIT = 10
SEARCH_MAX_LIMIT = 25


@tool(
    name="search_text",
    description=(
        "Search the knowledge graph for things whose names match a text term. "
        "This is the usual entry point: names are how a user refers to things, "
        "UIDs are how the graph does, and almost every task starts by turning "
        "one into the other. Typos are tolerated, and any of a thing's names "
        "counts (synonyms, abbreviations, codes, symbols). It also finds things "
        "by meaning: a description or a related word ('a vehicle for "
        "passengers', 'worker') can find a thing none of whose names match "
        "(car, employee). Name matches come first, then meaning matches. "
        "Returns `hits`, one per thing, best first: its uid and own name, how "
        "it was found (found: name, meaning or both), the name that matched "
        "(matchedName) and the relation type of the fact carrying that name "
        "(matchedVia: 1981 synonym, 5523 symbol …), whether it is a kind or an "
        "individual (nature), its category, its definition, and its parents: "
        "a kind's supertypes (via 1146), an individual's kind (via 1225), a "
        "value's kind (via 1726). Values (colours, units, currencies …) are "
        "left out unless valuesOf names the kind they are values of. Numbers "
        "match only by their exact name, and dates and periods never match. "
        "`retrieval.vectors` is `unavailable` when meaning search couldn't run "
        "this time: then only names were searched, so a miss proves less."
    ),
    properties={
        "searchTerm": {
            "type": "string",
            "description": "Text to match against the names of things.",
        },
        "limit": {
            "type": "integer",
            "description": (
                f"How many hits, at most {SEARCH_MAX_LIMIT} "
                f"({SEARCH_DEFAULT_LIMIT} if omitted)."
            ),
        },
        "kindUID": {
            "type": "integer",
            "description": (
                "Only this kind and its subtypes (kinds, not individuals). "
                "E.g. 730044 for kinds of physical object."
            ),
        },
        "valuesOf": {
            "type": "integer",
            "description": (
                "Search the values of this kind and its subtypes instead of "
                "leaving values out. E.g. 1733 (scale) for units of measure."
            ),
        },
    },
    required=["searchTerm"],
)
async def search_text(
    ctx: ToolContext,
    searchTerm: str,
    limit: int = None,
    kindUID: int = None,
    valuesOf: int = None,
) -> Any:
    limit = SEARCH_DEFAULT_LIMIT if limit is None else limit
    result = await ctx.rest.get(
        "/generalSearch/hybrid",
        ctx.jwt,
        params={
            "query": searchTerm,
            "limit": max(1, min(int(limit), SEARCH_MAX_LIMIT)),
            # httpx can't encode a nested object as a query parameter; Portal
            # takes the filter as JSON too.
            "filter": (
                json.dumps({"type": "constraint", "uid": kindUID})
                if kindUID is not None
                else None
            ),
            "valuesOf": valuesOf,
        },
    )
    return with_found(result)


def found_by(sources: Any) -> Optional[str]:
    """How search:hybrid found a hit (#965): by name, by meaning or both."""
    if not isinstance(sources, dict):
        return None
    name = sources.get("trgm") is not None
    meaning = sources.get("vector") is not None
    if name and meaning:
        return "both"
    if name:
        return "name"
    if meaning:
        return "meaning"
    return None


def with_found(result: Any) -> Any:
    """Each hit's `sources` (two scores the model can't act on) as one word.

    `found` is shorter, says whether a hit only means something like the term,
    and is what the search log reads (`agent/search_tracker.py`).
    """
    if not isinstance(result, dict) or not isinstance(result.get("hits"), list):
        return result
    hits = []
    for hit in result["hits"]:
        if isinstance(hit, dict) and "sources" in hit:
            found = found_by(hit["sources"])
            hit = {k: v for k, v in hit.items() if k != "sources"}
            if found:
                hit["found"] = found
        hits.append(hit)
    return {**result, "hits": hits}


@tool(
    name="search_by_uid",
    description=(
        "Look up an entity by its exact UID. Use when a UID is already in hand "
        "and only its identity is needed; for anything about its structure, "
        "prefer get_model."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def search_by_uid(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get("/generalSearch/uid", ctx.jwt, params={"uid": uid})


@tool(
    name="resolve_entities",
    description=(
        "Get the full subtype cone (every descendant kind) of several UIDs at "
        "once. Use ONLY when you genuinely need descendant sets for multiple "
        "entities together — for one entity prefer get_subtypes_cone. "
        "WARNING: this returns very large results. A single broad kind can "
        "have thousands of descendants, so ask for the narrowest kinds you "
        "can and never call this to find out what a UID is named — it "
        "returns NO names. To name a UID, use search_by_uid."
    ),
    properties={
        "uids": {
            "type": "array",
            "items": {"type": "integer"},
            "description": "The UIDs to resolve.",
        }
    },
    required=["uids"],
)
async def resolve_entities(ctx: ToolContext, uids: List[int]) -> Any:
    return await ctx.rest.post("/concept/entities", ctx.jwt, json={"uids": uids})


# --------------------------------------------------------------------------
# What KIND of thing is this
# --------------------------------------------------------------------------


@tool(
    name="get_entity_category",
    description=(
        "Return an entity's quintessential category — one of 'physical object', "
        "'aspect', 'role', 'relation', 'occurrence', 'state', 'information', or "
        "'anything'. This is the single most useful orienting question about an "
        "unfamiliar entity: the category determines what it can participate in "
        "and which questions even make sense to ask about it. Resolved by "
        "walking the entity's own classification chain, not guessed from context."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_entity_category(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get("/retrieveEntity/category", ctx.jwt, params={"uid": uid})


@tool(
    name="get_entity_type",
    description=(
        "Say whether an entity is a KIND, an INDIVIDUAL, or a QUALIFICATION. "
        "A kind is a type (it has a specialization fact, relation 1146); an "
        "individual is an instance of a kind (a classification fact, 1225). "
        "Many questions are only meaningful for one or the other, so check this "
        "before assuming."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_entity_type(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get("/retrieveEntity/type", ctx.jwt, params={"uid": uid})


@tool(
    name="get_model",
    description=(
        "Return the full semantic model of an entity — its name, category, "
        "definition, classifiers, and the structured facts that make it up. "
        "This is the richest single view of one entity and usually the right "
        "second call after finding a UID. Auto-detects kind vs individual, so "
        "there is no need to establish which first."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_model(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get(f"/model/{uid}", ctx.jwt)


# --------------------------------------------------------------------------
# Taxonomy
# --------------------------------------------------------------------------


@tool(
    name="get_specialization_hierarchy",
    description=(
        "Walk UPWARD from an entity to the root, returning the chain of "
        "supertypes. Answers 'what is this, more generally?' and is how to "
        "establish that one kind falls under another. The upward direction is "
        "the one GEL queries cannot express — they expand downward to subtypes."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_specialization_hierarchy(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get(f"/concept/specialization-hierarchy/{uid}", ctx.jwt)


@tool(
    name="get_subtypes_cone",
    description=(
        "Return ALL descendants of a kind, transitively — the whole subtree, not "
        "just immediate children. Answers 'what kinds of X are there?'. Beware "
        "breadth: a cone over a high-level kind can run to hundreds of entities, "
        "so prefer a specific starting kind over a root."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_subtypes_cone(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get("/fact/subtypes-cone", ctx.jwt, params={"uid": uid})


# --------------------------------------------------------------------------
# Facts
# --------------------------------------------------------------------------


@tool(
    name="get_all_related_facts",
    description=(
        "Return every fact where the entity appears on either side — its "
        "relationships, aspects, and participations. The broadest view of how an "
        "entity connects to the rest of the graph.\n\n"
        "Note: taxonomic facts (relation 1146) are EXCLUDED by design, so a "
        "kind that only sits in the taxonomy returns nothing here. That is not "
        "an error — use get_specialization_hierarchy or get_subtypes_cone for "
        "the taxonomic spine."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def get_all_related_facts(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.get("/fact/all-related", ctx.jwt, params={"uid": uid})


# --------------------------------------------------------------------------
# GEL — the escape hatch
# --------------------------------------------------------------------------


@tool(
    name="execute_query",
    description=(
        "Run a GEL (Gellish Expression Language) query. The escape hatch for "
        "anything the curated tools do not reach — multi-hop patterns, "
        "constraints across several facts, negation.\n\n"
        "A query is one or more lines of `subject > relation > object`, where "
        "`?N` is a placeholder to solve for and `*` is a wildcard. Adjacent "
        "lines are ANDed and each matches a DIFFERENT fact; a shared `?N` binds "
        "them together. Concrete relation UIDs expand to their subtypes "
        "automatically — prefix with `=` (e.g. `=1146`) for an exact match.\n\n"
        "Example — every kind of physical object: `?1 > 1146 > 730044`.\n\n"
        "Validate first with validate_query if the syntax is uncertain."
    ),
    properties={
        "query": {"type": "string", "description": "The GEL query text."},
        "page": {"type": "integer", "description": "1-based page number."},
        "pageSize": {"type": "integer", "description": "Results per page."},
    },
    required=["query"],
)
async def execute_query(
    ctx: ToolContext, query: str, page: int = None, pageSize: int = None
) -> Any:
    body: Dict[str, Any] = {"query": query}
    if page is not None:
        body["page"] = page
    if pageSize is not None:
        body["pageSize"] = pageSize
    return await ctx.rest.post("/query/execute", ctx.jwt, json=body)


@tool(
    name="validate_query",
    description=(
        "Check a GEL query's syntax without running it. Cheaper than a failed "
        "execute_query, and the error says what is actually wrong with the "
        "expression."
    ),
    properties={"query": {"type": "string", "description": "The GEL query text."}},
    required=["query"],
)
async def validate_query(ctx: ToolContext, query: str) -> Any:
    return await ctx.rest.post("/query/validate", ctx.jwt, json={"query": query})


# --------------------------------------------------------------------------
# Methods (listing only — invocation is a write and out of scope)
# --------------------------------------------------------------------------


@tool(
    name="list_methods",
    description=(
        "List the methods available on an entity — the operations the graph "
        "itself declares for it, resolved through its kind hierarchy. Useful for "
        "discovering what an entity affords. A kind and its individuals have "
        "different methods: on a kind this lists what the kind itself can do "
        "(name it, place it under a supertype, make an individual of it); set "
        "forIndividuals to list instead what its individuals can do.\n\n"
        "Listing only: invoking a method is a write and is out of scope."
    ),
    properties={
        "uid": UID_PARAM,
        "forIndividuals": {
            "type": "boolean",
            "description": (
                "Only for a kind: list the methods of its individuals "
                "instead of the kind's own."
            ),
        },
    },
    required=["uid"],
)
async def list_methods(ctx: ToolContext, uid: int, forIndividuals: bool = False) -> Any:
    params = {"forIndividuals": "true"} if forIndividuals else None
    return await ctx.rest.get(f"/method/list/{uid}", ctx.jwt, params=params)


# --------------------------------------------------------------------------
# What the user is currently looking at
# --------------------------------------------------------------------------

# The fields that make a fact readable. The route returns 36 per fact —
# provenance, bitemporality, cardinalities, roles, language — and about 1.3 KB
# each, so a few hundred loaded facts would be hundreds of KB of context spent
# on columns nobody asked about. The triple plus its UIDs is what a question
# about the environment is actually about; anything more comes from
# get_all_related_facts on a specific entity.
# The projection moved to `src/environment/projection.py` in #995: the tracker
# and the diffs report the same seven fields, and three copies of "what the
# environment's contents are" is three chances to disagree.
from ..environment.projection import FACT_FIELDS as _FACT_FIELDS


@tool(
    name="get_environment_facts",
    description=(
        "List the facts currently loaded in the user's environment — what they "
        "are looking at on screen right now. The <environment> block in each "
        "user message already lists them when there are few enough; use this "
        "when that block says there are too many to list, or to see the "
        "environment again after you have loaded or unloaded something in "
        "this turn (the block only updates with the user's next message)."
    ),
    properties={},
    required=[],
)
async def get_environment_facts(ctx: ToolContext) -> Any:
    body = await ctx.rest.get("/environment/retrieve", ctx.jwt)

    env = body if isinstance(body, dict) else {}
    # Portal answers this route with the environment at the top level, but has
    # historically nested it under `environment` — tolerate both.
    if isinstance(env.get("environment"), dict):
        env = env["environment"]

    facts = env.get("facts") or []

    return {
        "facts": [
            {field: fact.get(field) for field in _FACT_FIELDS}
            for fact in facts
            if isinstance(fact, dict)
        ],
        "totalCount": len(facts),
    }


READ_TOOLS = [
    search_text,
    search_by_uid,
    resolve_entities,
    get_environment_facts,
    get_entity_category,
    get_entity_type,
    get_model,
    get_specialization_hierarchy,
    get_subtypes_cone,
    get_all_related_facts,
    execute_query,
    validate_query,
    list_methods,
]

# Registry construction lives in `build.py` — there are two registries now
# (reads alone, and reads plus environment management), and composing them here
# would make this module import its own sibling.
