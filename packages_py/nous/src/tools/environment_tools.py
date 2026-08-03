"""Environment management — the agent's working memory (#995, ADR-027).

Nine tools that change what the user has loaded and selected. They are **not**
graph writes: they alter one person's working set, which only that person sees,
which they can already change by hand, and which changes nothing about what is
true. That is why they need no approval, `clear_environment` included.

All nine go to Portal REST routes that exist only for this. The WebSocket
session NOUS already holds could carry them for free, and deliberately does
not: `PortalSession._call` takes any action string, so the socket would put
`user:deleteEntity` one string away. Over REST there is no such route, so a
graph delete is unreachable rather than merely untooled.

The doctrine these descriptions carry, because the model reads them and not
the ADR:

  * **Prefer loading to reading.** Where a load equivalent exists, load — the
    user then sees what the agent is reasoning about. Reads are for questions
    answerable without showing anything.
  * **Prefer targeted loads to cones.** `load_subtypes_cone` is available and
    discouraged; a single cone can be thousands of facts.
"""

from typing import Any, Dict, List

from .registry import ToolContext, ToolRegistry, UID_PARAM, tool

UIDS_PARAM = {
    "type": "array",
    "items": {"type": "integer"},
    "description": "UIDs of the entities.",
}


# --------------------------------------------------------------------------
# Loading
# --------------------------------------------------------------------------


@tool(
    name="load_entity",
    description=(
        "Load an entity into the user's environment, so it appears on their "
        "screen and becomes part of what you are both looking at. This is the "
        "normal way to show someone something: prefer it over merely reading "
        "and describing, whenever the answer is about a thing rather than a "
        "number. Loading an entity brings its defining facts with it."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def load_entity(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/load-entity", ctx.jwt, json={"uid": uid}
    )


@tool(
    name="load_entities",
    description=(
        "Load several entities into the user's environment at once. Use when "
        "an answer involves a handful of related things — the members of a "
        "family, the parts of an assembly — so they arrive together rather "
        "than one at a time."
    ),
    properties={"uids": UIDS_PARAM},
    required=["uids"],
)
async def load_entities(ctx: ToolContext, uids: List[int]) -> Any:
    return await ctx.rest.post(
        "/environment/load-entities", ctx.jwt, json={"uids": uids}
    )


@tool(
    name="load_all_related_facts",
    description=(
        "Load every fact that relates an entity to anything else — its "
        "relationships, aspects, and involvements. This is the targeted load "
        "to reach for when a user asks what something is connected to, and "
        "the one to prefer over load_subtypes_cone: it returns what is "
        "actually about this entity rather than a whole branch of the "
        "taxonomy. Note that it excludes the specialization spine, so a kind's "
        "subtypes do not come back from here."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def load_all_related_facts(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/load-all-related-facts", ctx.jwt, json={"uid": uid}
    )


@tool(
    name="load_subtypes_cone",
    description=(
        "Load a kind and every kind beneath it in the taxonomy. USE SPARINGLY "
        "— a cone can be thousands of facts, enough to crowd out everything "
        "else you are holding, and it fills the user's screen with a whole "
        "branch they did not ask for. Reach for load_all_related_facts, "
        "load_entities, or the read tool get_subtypes_cone first, and use "
        "this only when the user explicitly wants a taxonomy branch shown."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def load_subtypes_cone(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/load-subtypes-cone", ctx.jwt, json={"uid": uid}
    )


# --------------------------------------------------------------------------
# Unloading
# --------------------------------------------------------------------------


@tool(
    name="unload_entity",
    description=(
        "Remove an entity from the user's environment. Use to tidy up after "
        "yourself when something you loaded turned out not to be relevant, or "
        "when the user asks for it to go."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def unload_entity(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/unload-entity", ctx.jwt, json={"uid": uid}
    )


@tool(
    name="unload_entities",
    description=(
        "Remove several entities from the user's environment at once. Prefer "
        "this to clear_environment when only part of what is loaded should go "
        "— it leaves the rest of the user's working set intact."
    ),
    properties={"uids": UIDS_PARAM},
    required=["uids"],
)
async def unload_entities(ctx: ToolContext, uids: List[int]) -> Any:
    return await ctx.rest.post(
        "/environment/unload-entities", ctx.jwt, json={"uids": uids}
    )


# --------------------------------------------------------------------------
# Selection
# --------------------------------------------------------------------------


@tool(
    name="select_entity",
    description=(
        "Move the user's selection to an entity, making it what 'this' refers "
        "to for both of you. Use after loading something the conversation is "
        "now about, so that the user's next 'what is this?' means what you "
        "just showed them. Refused if the entity is outside the user's "
        "collections — say so rather than working around it."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def select_entity(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/select-entity", ctx.jwt, json={"uid": uid}
    )


@tool(
    name="select_fact",
    description=(
        "Move the user's selection to a specific fact — one relationship "
        "rather than one thing. Use when the conversation is about a "
        "particular statement in the graph."
    ),
    properties={
        "uid": {
            "type": "integer",
            "description": "The fact's UID (a fact_uid, not an entity UID).",
        }
    },
    required=["uid"],
)
async def select_fact(ctx: ToolContext, uid: int) -> Any:
    return await ctx.rest.post(
        "/environment/select-fact", ctx.jwt, json={"uid": uid}
    )


# --------------------------------------------------------------------------
# Clearing
# --------------------------------------------------------------------------


@tool(
    name="clear_environment",
    description=(
        "Empty the user's environment completely. THERE IS NO UNDO, and the "
        "user may have spent real effort assembling what is loaded. Use only "
        "when they ask for a clean slate, or when the environment is so full "
        "of unrelated material that starting over is plainly what they want. "
        "To remove only some of what is loaded, use unload_entities instead."
    ),
    properties={},
    required=[],
)
async def clear_environment(ctx: ToolContext) -> Any:
    return await ctx.rest.post("/environment/clear", ctx.jwt, json={})


ENVIRONMENT_TOOLS = [
    load_entity,
    load_entities,
    load_all_related_facts,
    load_subtypes_cone,
    unload_entity,
    unload_entities,
    select_entity,
    select_fact,
    clear_environment,
]
