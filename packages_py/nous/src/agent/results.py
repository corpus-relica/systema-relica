"""What the model is shown of a tool result — this turn, and in later turns.

Two costs this file exists to cut, both measured rather than guessed:

  * **Raw fact rows.** Portal answers with every column of every fact — 36 of
    them, about 1.3 KB a row, including provenance, timestamps and the author's
    email address. One `get_all_related_facts` on a kind like `city` is roughly
    100k tokens of that. `compact` keeps what a fact *means*: the triple with
    its UIDs, plus the handful of optional columns that carry meaning when they
    are set (definitions, unit of measure, roles, context, intention, remarks).
  * **Results that never leave.** The conversation history keeps every tool
    result, and every later model call re-sends all of it. `shrink_earlier_turns`
    rewrites what the model is *shown* — never what is stored — so that a
    result read in an earlier turn comes back as one line naming the entities
    it was about, and the tool to call if the full result is needed again.
    Earlier turns' environment blocks are cut the same way: every turn carries
    the current contents, so an earlier copy is only ever out of date.

Everything here is deterministic. The same stored history always renders to
the same bytes, because the prompt cache matches on bytes: a shortened result
that came out differently on the next call would miss the cache it exists to
make cheap.
"""

import json
from typing import Any, Dict, List, Optional, Sequence, Tuple

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage

from ..environment.projection import FACT_FIELDS, MEANINGFUL_FIELDS, compact_fact

# Marks a failed tool call in the string handed back to the model.
#
# Failure has to be visibly different from an empty result. Under
# collection-scoping default-deny an unscoped or unauthorized read SUCCEEDS and
# returns nothing, so "[]" and "that broke" are otherwise indistinguishable —
# and a model told nothing went wrong will confidently report that the graph
# contains nothing. #982 diagnosed exactly that failure, one layer down.
TOOL_ERROR_PREFIX = "TOOL_ERROR"

# A result from an earlier turn this small is kept whole: shortening it would
# save almost nothing and could lose the one detail the next turn needs (a
# category, a type, a short model).
KEEP_UNDER_CHARS = 1000

# How many entities a shortened result names before it just counts the rest.
MAX_NAMED_ENTITIES = 12

_THINKING_BLOCKS = {"thinking", "redacted_thinking"}

# Stands in for an earlier reply that was thinking and nothing else.
NO_REPLY = "(No answer was given in this turn.)"

# The environment header's wrapper. Built here as well as recognized here, so
# the two cannot drift apart.
ENVIRONMENT_OPEN = "<environment>"
ENVIRONMENT_CLOSE = "</environment>"

# Stands in for an earlier turn's environment block. Every turn carries the
# current contents, so an earlier copy is only ever out of date.
EARLIER_ENVIRONMENT = (
    f"{ENVIRONMENT_OPEN}\n"
    "(An earlier view of the environment. The latest message has the current one.)\n"
    f"{ENVIRONMENT_CLOSE}"
)


def environment_block(context: str) -> Dict[str, Any]:
    """The text block that carries a turn's environment header."""
    return {"type": "text", "text": f"{ENVIRONMENT_OPEN}\n{context}\n{ENVIRONMENT_CLOSE}"}


def _is_environment_block(block: Any) -> bool:
    return (
        isinstance(block, dict)
        and block.get("type") == "text"
        and str(block.get("text", "")).startswith(ENVIRONMENT_OPEN)
    )


# --------------------------------------------------------------------------
# This turn: fact rows cut to what they mean
# --------------------------------------------------------------------------


def is_fact_row(value: Any) -> bool:
    """Whether `value` looks like a fact row from Portal."""
    return (
        isinstance(value, dict)
        and "fact_uid" in value
        and "rel_type_uid" in value
        and ("lh_object_uid" in value or "rh_object_uid" in value)
    )


def compact(result: Any) -> Any:
    """`result` with every fact row inside it compacted, wherever it sits.

    Walks the whole structure rather than looking under known keys: Portal is
    not uniform (`facts`, `entity.facts`, `groundingFacts`, a bare list), and a
    shape this misses would simply pass through at full size.
    """
    if is_fact_row(result):
        return compact_fact(result)
    if isinstance(result, dict):
        return {key: compact(value) for key, value in result.items()}
    if isinstance(result, list):
        return [compact(item) for item in result]
    return result


# --------------------------------------------------------------------------
# This turn: no answer bigger than the model can take (#999)
# --------------------------------------------------------------------------

# Says, on an answer `fit` had to cut, what was done to it.
CUT_NOTE = (
    "This answer was cut to stay under {limit} characters: its longest lists "
    "keep their first items (a `…Omitted` key beside a list says how many went), "
    "and its longest texts were shortened. Ask a narrower question for the rest."
)

# A text `fit` shortens keeps at least this much, and says what went.
_MIN_TEXT = 200

# Enough rounds to halve any list a tool returns down to one item; a bound so
# the loop can never run away.
_MAX_ROUNDS = 200


def _json_size(value: Any) -> int:
    return len(json.dumps(value, ensure_ascii=False, default=str))


def _largest(value: Any, parent: Any = None, key: Any = None):
    """`value`'s JSON size, and the largest list and text inside it.

    Sizes are summed bottom-up with `json.dumps`'s own separators, so one walk
    measures the whole answer and finds what to cut.
    """
    best_list = best_text = None  # (size, container, key, value)
    if isinstance(value, dict):
        size = 2 + 2 * max(len(value) - 1, 0)
        for k, v in value.items():
            child, child_list, child_text = _largest(v, value, k)
            size += _json_size(str(k)) + 2 + child
            if child_list and (not best_list or child_list[0] > best_list[0]):
                best_list = child_list
            if child_text and (not best_text or child_text[0] > best_text[0]):
                best_text = child_text
        return size, best_list, best_text
    if isinstance(value, list):
        size = 2 + 2 * max(len(value) - 1, 0)
        for i, v in enumerate(value):
            child, child_list, child_text = _largest(v, value, i)
            size += child
            if child_list and (not best_list or child_list[0] > best_list[0]):
                best_list = child_list
            if child_text and (not best_text or child_text[0] > best_text[0]):
                best_text = child_text
        if len(value) > 1 and (not best_list or size > best_list[0]):
            best_list = (size, parent, key, value)
        return size, best_list, best_text
    size = _json_size(value)
    if isinstance(value, str) and len(value) > _MIN_TEXT:
        best_text = (size, parent, key, value)
    return size, best_list, best_text


def fit(result: Any, limit: int) -> Any:
    """`result` cut until its JSON is at most `limit` characters.

    The last guard before an answer reaches the model: a tool nobody shaped
    (`get_model`, `list_methods`, a tool added later) must not be able to end
    the turn by being too big. Paged answers are sized before they get here
    and pass through as they are.

    Cuts the largest list in half until the answer fits, leaving a
    `<key>Omitted` count beside it, and, when no list is left to cut, halves
    the largest text. Deterministic: the same answer is always cut the same
    way. A failure (`TOOL_ERROR`) is never cut.
    """
    if isinstance(result, str):
        if result.startswith(TOOL_ERROR_PREFIX) or len(result) <= limit:
            return result
        keep = max(limit - 100, _MIN_TEXT)
        return f"{result[:keep]} … [cut: {len(result) - keep} more characters]"

    if _json_size(result) <= limit:
        return result

    # A copy, so the caller's object (the registry's answer) stays whole.
    work: Any = {"items": json.loads(json.dumps(result, default=str))}
    omitted_in_lists = 0
    for _ in range(_MAX_ROUNDS):
        size, big_list, big_text = _largest(work["items"], work, "items")
        if size + _json_size(CUT_NOTE.format(limit=limit)) + 40 <= limit:
            break
        if big_list:
            _, parent, key, items = big_list
            drop = len(items) - len(items) // 2
            parent[key] = items[: len(items) // 2]
            if isinstance(parent, dict):
                counter = f"{key}Omitted"
                parent[counter] = parent.get(counter, 0) + drop
            else:
                omitted_in_lists += drop
        elif big_text:
            _, parent, key, text = big_text
            keep = max(len(text) // 2, _MIN_TEXT)
            parent[key] = f"{text[:keep]} … [cut: {len(text) - keep} more characters]"
        else:
            break

    note = CUT_NOTE.format(limit=limit)
    if omitted_in_lists:
        note += f" {omitted_in_lists} items of nested lists went."
    items = work["items"]
    if isinstance(items, dict):
        return {**items, "cutNote": note}
    return {
        "items": items,
        "itemsOmitted": work.get("itemsOmitted", 0),
        "cutNote": note,
    }


# --------------------------------------------------------------------------
# Later turns: earlier results shortened to one line
# --------------------------------------------------------------------------


def _fact_rows(value: Any) -> List[Dict[str, Any]]:
    if is_fact_row(value):
        return [value]
    if isinstance(value, dict):
        return [row for item in value.values() for row in _fact_rows(item)]
    if isinstance(value, list):
        return [row for item in value for row in _fact_rows(item)]
    return []


def _entities(rows: Sequence[Dict[str, Any]]) -> List[Tuple[Any, Any]]:
    """Distinct (uid, name) pairs on either side of the rows, in order."""
    seen = set()
    entities = []
    for row in rows:
        for side in ("lh", "rh"):
            uid = row.get(f"{side}_object_uid")
            if uid is None or uid in seen:
                continue
            seen.add(uid)
            entities.append((uid, row.get(f"{side}_object_name")))
    return entities


def _hits(value: Any) -> List[Dict[str, Any]]:
    """The hits of a search answer (`{hits: [...]}`, #1208)."""
    hits = value.get("hits") if isinstance(value, dict) else None
    if not isinstance(hits, list):
        return []
    return [hit for hit in hits if isinstance(hit, dict) and "uid" in hit]


def _hit_label(hit: Dict[str, Any]) -> str:
    """A hit's UID, with its nature ("kind", "individual" …) when it has one:
    without it, a later "are those kinds?" costs one lookup per hit."""
    nature = hit.get("nature")
    return f"{hit['uid']}, {nature}" if nature else str(hit["uid"])


def _named(entities: Sequence[Tuple[Any, Any]]) -> str:
    named = ", ".join(
        f"{name} ({uid})" for uid, name in entities[:MAX_NAMED_ENTITIES]
    )
    more = len(entities) - MAX_NAMED_ENTITIES
    if more > 0:
        named += f" and {more} more"
    return named


def _page_of(parsed: Any) -> str:
    """Which part of a paged answer it was (#999), e.g. " (101 to 200 of 3586)".

    Without it, a stand-in for one page of a cone reads as if the cone held
    only that page, and the agent never asks for the rest.
    """
    if not isinstance(parsed, dict):
        return ""
    total, shown = parsed.get("totalCount"), parsed.get("shown")
    if not isinstance(total, int) or not isinstance(shown, int) or shown >= total:
        return ""
    start = parsed.get("offset") if isinstance(parsed.get("offset"), int) else 0
    return f" ({start + 1} to {start + shown} of {total})"


def shorten(tool: Optional[str], content: str) -> str:
    """The one-line stand-in for a result read in an earlier turn.

    Names the entities it was about, with their UIDs, because the agent is
    told to use only UIDs a tool gave it — a stand-in that dropped them would
    push it to search again for things it already found.
    """
    tool_name = tool or "the tool"
    try:
        parsed = json.loads(content)
    except (TypeError, ValueError):
        parsed = None

    hits = _hits(parsed)
    if hits:
        named = _named([(_hit_label(hit), hit.get("name")) for hit in hits])
        noun = "hit" if len(hits) == 1 else "hits"
        return (
            f"[Shortened: read in an earlier turn. {len(hits)} {noun}: "
            f"{named}. Call {tool_name} again if you need the full result.]"
        )

    rows = _fact_rows(parsed) if parsed is not None else []
    if rows:
        named = _named(_entities(rows))
        noun = "fact" if len(rows) == 1 else "facts"
        about = f", about {named}" if named else ""
        return (
            f"[Shortened: read in an earlier turn. {len(rows)} {noun}"
            f"{_page_of(parsed)}{about}. "
            f"Call {tool_name} again if you need the full result.]"
        )

    return (
        f"[Shortened: read in an earlier turn ({len(content)} characters). "
        f"Call {tool_name} again if you need the full result.]"
    )


def _shrink_tool_message(msg: ToolMessage) -> ToolMessage:
    content = msg.content
    text = content if isinstance(content, str) else json.dumps(
        content, ensure_ascii=False, default=str
    )

    # A failure is kept whole: "that call failed" and "that call found
    # nothing" must stay distinguishable in every later turn, not only this one.
    if len(text) < KEEP_UNDER_CHARS or text.startswith(TOOL_ERROR_PREFIX):
        return msg

    return msg.model_copy(update={"content": shorten(msg.name, text)})


def _earlier_assistant(msg: AIMessage) -> AIMessage:
    """An earlier assistant message: thinking out, content always as blocks.

    Thinking out is required, not tidying. Shortening edits the history, and
    models that bind thinking to the exact history it was produced in (Claude
    Fable 5.1, Claude Opus 5.5 on newer accounts) reject a replayed thinking
    block whose history changed. Earlier turns are complete, so their thinking
    is no longer needed; only the current turn's must go back unchanged.

    Content always as a list of blocks, so the message renders the same
    whether or not it carries the end-of-turn cache marker (which needs a
    block to sit on). A string in one call and a block list in the next could
    render differently and miss the cache.
    """
    content = msg.content
    if isinstance(content, str):
        kept = [{"type": "text", "text": content}] if content else []
    else:
        kept = [
            block
            for block in content
            if not (isinstance(block, dict) and block.get("type") in _THINKING_BLOCKS)
        ]
    if not kept and not msg.tool_calls:
        # A turn that ended in thinking alone (the user was told no answer
        # came). An assistant message with no content is rejected outright.
        kept = [{"type": "text", "text": NO_REPLY}]
    if kept == content:
        return msg
    return msg.model_copy(update={"content": kept})


def _earlier_user(msg: HumanMessage) -> HumanMessage:
    """An earlier user message, its environment block cut to one line."""
    if not isinstance(msg.content, list):
        return msg
    content = [
        {"type": "text", "text": EARLIER_ENVIRONMENT} if _is_environment_block(block) else block
        for block in msg.content
    ]
    if content == msg.content:
        return msg
    return msg.model_copy(update={"content": content})


def _mark_end_of_turn(msg: BaseMessage, cache_control: Dict[str, str]) -> BaseMessage:
    """The previous turn's last message, with a cache marker on its last block.

    Why it is needed: shortening happens at turn boundaries, so from this
    turn on the previous turn's messages read differently than they did while
    it ran. The prefix *before* that turn is unchanged, but a cache read can
    only land where an earlier request put a marker. Marking the end of the
    previous turn every turn leaves a read point exactly there for the next
    one; without it, every turn would re-write the whole shortened history.
    """
    if not isinstance(msg, AIMessage) or not isinstance(msg.content, list):
        return msg
    if not msg.content or not isinstance(msg.content[-1], dict):
        return msg
    if msg.content[-1].get("type") != "text":
        # Only a text block is a safe place for it; a turn that ended any
        # other way (cut off mid tool call) just goes unmarked.
        return msg
    last = {**msg.content[-1], "cache_control": cache_control}
    return msg.model_copy(update={"content": [*msg.content[:-1], last]})


def shrink_earlier_turns(
    messages: Sequence[BaseMessage],
    cache_control: Optional[Dict[str, str]] = None,
) -> List[BaseMessage]:
    """The history as the model should see it this call.

    Everything before the latest user message belongs to an earlier turn:
    large tool results there are shortened, environment blocks cut to one
    line (the latest message has the current one), and thinking dropped. The
    current turn is left exactly as it is — the agent is still working with it.

    With `cache_control`, the previous turn's last message is also marked, so
    the shortened history stays cached from one turn to the next.
    """
    messages = list(messages)

    current_turn_starts = None
    for index in range(len(messages) - 1, -1, -1):
        if isinstance(messages[index], HumanMessage):
            current_turn_starts = index
            break

    if not current_turn_starts:
        # No earlier turn (first message, or no user message at all).
        return messages

    earlier = []
    for msg in messages[:current_turn_starts]:
        if isinstance(msg, ToolMessage):
            msg = _shrink_tool_message(msg)
        elif isinstance(msg, AIMessage):
            msg = _earlier_assistant(msg)
        elif isinstance(msg, HumanMessage):
            msg = _earlier_user(msg)
        earlier.append(msg)

    if cache_control:
        earlier[-1] = _mark_end_of_turn(earlier[-1], cache_control)

    return earlier + messages[current_turn_starts:]


def make_shrink_hook(cache_control: Optional[Dict[str, str]] = None):
    """A LangGraph `pre_model_hook` that shows the model the shortened history.

    It returns `llm_input_messages`, which the graph hands to the model and
    does NOT write back to state — the stored conversation keeps every result
    in full, so shortening can be changed later without losing anything.
    """

    def shrink_hook(state: Any) -> Dict[str, Any]:
        messages = state["messages"] if isinstance(state, dict) else state.messages
        return {"llm_input_messages": shrink_earlier_turns(messages, cache_control)}

    return shrink_hook


# Without a cache marker: for providers other than Anthropic, and for tests.
shrink_hook = make_shrink_hook()
