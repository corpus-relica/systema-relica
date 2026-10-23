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

A change's reply repeats at most `LOAD_ECHO_LIMIT` of the facts it moved
(#999): the whole of a cone load in the reply used to be enough to end the
turn. Everything is still loaded; ADR-027's "no cap on what the environment
holds" stands, and `get_environment_facts` reads it a page at a time.
"""

from typing import Any, Dict, List

from ..environment.projection import distill_all
from .registry import ToolContext, ToolRegistry, UID_PARAM, tool
from .shaping import LOAD_ECHO_LIMIT

UIDS_PARAM = {
    "type": "array",
    "items": {"type": "integer"},
    "description": "UIDs of the entities.",
}


def without_environment(result: Any) -> Any:
    """A change's result with the whole-environment copy replaced by a count.

    Aperture answers every load and unload with the environment as it stands
    afterwards — all of it, not just what changed. Handed to the model, that
    is a second full copy of its working memory in every later call of the
    turn, on top of the one in the user's message, and it grows with the
    environment. What the agent needs from a change is what the change did
    (`facts`, kept) and how big the environment now is (the count); the next
    message carries the current contents, and `get_environment_facts` reads
    them mid-turn. Viewfinder and other Portal callers still get the full
    response: this trims only what NOUS hands its model.
    """
    if not isinstance(result, dict):
        return result
    trimmed = {
        key: without_environment(value) if key == "data" else value
        for key, value in result.items()
        if key != "environment"
    }
    environment = result.get("environment")
    if isinstance(environment, dict):
        facts = environment.get("facts")
        trimmed["environmentFactCount"] = len(facts) if isinstance(facts, list) else None
    return trimmed


def with_few_facts(result: Any, verb: str) -> Any:
    """A change's result repeating at most `LOAD_ECHO_LIMIT` of its facts.

    Aperture answers a load with every fact it just loaded. For a cone that is
    thousands, and the model got them all in the reply, on top of the
    environment it now holds. The reply keeps the first few (as the seven
    readable fields), the true count (`totalCount`), and says where the rest
    are. Nothing about the change itself is undone.
    """
    if not isinstance(result, dict):
        return result
    facts = result.get("facts")
    if not isinstance(facts, list) or len(facts) <= LOAD_ECHO_LIMIT:
        return result
    return {
        **result,
        "facts": distill_all(facts[:LOAD_ECHO_LIMIT]),
        "totalCount": len(facts),
        "shown": LOAD_ECHO_LIMIT,
        "truncated": True,
        "note": (
            f"This change {verb} {len(facts)} facts; the first {LOAD_ECHO_LIMIT} "
            "are shown. All of them are in the environment as it now stands: "
            "get_environment_facts reads it a page at a time."
        ),
    }


async def _change(ctx: ToolContext, path: str, body: Dict[str, Any]) -> Any:
    verb = "unloaded" if "/unload" in path or path.endswith("/clear") else "loaded"
    return with_few_facts(
        without_environment(await ctx.rest.post(path, ctx.jwt, json=body)), verb
    )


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
    return await _change(ctx, "/environment/load-entity", {"uid": uid})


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
    return await _change(ctx, "/environment/load-entities", {"uids": uids})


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
    return await _change(ctx, "/environment/load-all-related-facts", {"uid": uid})


@tool(
    name="load_subtypes_cone",
    description=(
        "Load a kind and every kind beneath it in the taxonomy. USE SPARINGLY "
        "— a cone can be thousands of facts, enough to crowd out everything "
        "else you are holding, and it fills the user's screen with a whole "
        "branch they did not ask for. Reach for load_all_related_facts, "
        "load_entities, or the read tool get_subtypes_cone first, and use "
        "this only when the user explicitly wants a taxonomy branch shown. "
        f"The reply repeats at most {LOAD_ECHO_LIMIT} of the facts it loaded, "
        "with their total; get_environment_facts reads all of them a page at "
        "a time."
    ),
    properties={"uid": UID_PARAM},
    required=["uid"],
)
async def load_subtypes_cone(ctx: ToolContext, uid: int) -> Any:
    return await _change(ctx, "/environment/load-subtypes-cone", {"uid": uid})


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
    return await _change(ctx, "/environment/unload-entity", {"uid": uid})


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
    return await _change(ctx, "/environment/unload-entities", {"uids": uids})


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
    return await _change(ctx, "/environment/select-entity", {"uid": uid})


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
    return await _change(ctx, "/environment/select-fact", {"uid": uid})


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
    return await _change(ctx, "/environment/clear", {})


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
