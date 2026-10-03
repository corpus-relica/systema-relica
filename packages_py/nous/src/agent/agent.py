"""The agent loop.

LangGraph rather than a hand-rolled tool loop, and deliberately so: multi-step
planning, checkpointing, and eventually human-in-the-loop approval on writes
all live in a graph. Writes are out of scope here, but the **interrupt seam is
built now** — retrofitting an interrupt into a loop assembled without one is
the expensive version of this.

Checkpointing is `MemorySaver`, deliberately non-durable. Conversation history
resets when the process restarts. That is an accepted, documented limitation
rather than an oversight: a durable store is a platform decision, and this is a
local one that should not quietly become architecture.

Streaming is `astream(stream_mode="updates")` rather than `ainvoke`. Per-step
progress events are impossible otherwise, and wall-clock here is dominated by
tool round-trips — seeing which query ran is more informative than watching
tokens arrive.

What each call costs is shaped here too, because every model call re-sends
everything before it:

  * The system prompt is byte-identical on every turn and carries a cache
    marker. What changes per turn — the environment — rides at the front of the
    user's message instead, where it invalidates nothing before it.
  * Earlier turns reach the model shortened (`results.make_shrink_hook`), so a
    large result is paid for in the turn that read it and not in every turn
    after.
  * Token usage is totalled per turn and logged, cache reads and writes
    separately — the only way to see whether caching is actually working.
"""

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Dict, List, Optional, Union

from langchain_core.messages import AIMessage, SystemMessage, ToolMessage
from langgraph.checkpoint.memory import MemorySaver
from langgraph.prebuilt import create_react_agent

from ..tools import ToolContext, ToolRegistry
from .model import build_model, cache_control as configured_cache_control
from .results import environment_block, make_shrink_hook
from .search_tracker import SearchTracker
from .tool_bridge import bind_tools

logger = logging.getLogger(__name__)

# "Work out the cache marker from the configured model", as distinct from an
# explicit None, which means "no marker".
_FROM_CONFIG = object()

# How many graph steps one turn may take before it is cut off.
#
# A cap rather than trust: a tool loop that does not converge burns the user's
# credential (access tokens live 15 minutes) and their money, and produces
# nothing. Generous enough for a genuine multi-hop traversal — resolve a name,
# check a category, walk a hierarchy, read a model — and far short of runaway.
DEFAULT_RECURSION_LIMIT = 25

# What the user gets when the loop ends without the model saying anything.
# Never an empty string: that renders as a blank reply, which reads as the
# system being broken in a way the user cannot report.
NO_ANSWER = (
    "I was not able to finish working that out. Try narrowing the question, or "
    "ask again about a specific entity."
)


@dataclass
class AgentStep:
    """One observable thing the agent did.

    Deliberately transport-agnostic. The wire event (#987's
    `ChatProgressEventSchema`) is assembled from these by `progress.py` — the
    loop should not know what a socket is, and a rendering decision like "how
    do we summarize 1000 facts" does not belong in the same place as the graph.
    """

    kind: str  # "tool_call" | "tool_result" | "thought"
    tool: Optional[str] = None
    tool_call_id: Optional[str] = None
    args: Optional[Dict[str, Any]] = None
    result: Any = None
    text: Optional[str] = None


@dataclass
class TurnUsage:
    """Tokens one turn cost, summed over its model calls.

    `input_tokens` is everything the model read, cached or not — LangChain adds
    Anthropic's cache reads and writes back into it — so the uncached remainder
    is what is left after taking both out. Those three bill at different rates
    (writes above the base price, reads at a fraction of it), which is why they
    are kept apart rather than summed into one number.
    """

    model_calls: int = 0
    input_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    output_tokens: int = 0

    @property
    def uncached_input_tokens(self) -> int:
        return max(
            self.input_tokens - self.cache_read_tokens - self.cache_write_tokens, 0
        )

    def add(self, usage: Optional[Dict[str, Any]]) -> None:
        """Count one model call's `usage_metadata`. Tolerates it being absent."""
        if not usage:
            return
        details = usage.get("input_token_details") or {}
        # LangChain reports a write either as `cache_creation` or split by
        # lifetime, zeroing the generic key when it splits — so the sum counts
        # each write once.
        writes = sum(
            details.get(key) or 0
            for key in (
                "cache_creation",
                "ephemeral_5m_input_tokens",
                "ephemeral_1h_input_tokens",
            )
        )
        self.model_calls += 1
        self.input_tokens += usage.get("input_tokens") or 0
        self.cache_read_tokens += details.get("cache_read") or 0
        self.cache_write_tokens += writes
        self.output_tokens += usage.get("output_tokens") or 0

    def render(self) -> str:
        return (
            f"{self.model_calls} model calls; input {self.input_tokens:,} tokens "
            f"(cache read {self.cache_read_tokens:,}, cache write "
            f"{self.cache_write_tokens:,}, uncached {self.uncached_input_tokens:,}); "
            f"output {self.output_tokens:,}"
        )


@dataclass
class AgentTurn:
    answer: str
    steps: List[AgentStep] = field(default_factory=list)
    usage: TurnUsage = field(default_factory=TurnUsage)


class NOUSAgent:
    """Runs one conversational turn against the graph, as one user.

    The model and checkpointer live for the process; **tools are bound per
    turn**, because they carry the asking user's credential. The graph is
    therefore assembled per turn too, which is cheap. The tool list and system
    prompt it is assembled from come out byte-identical every time, which is
    what lets them be cached across turns and users.
    """

    def __init__(
        self,
        registry: ToolRegistry,
        model: Any = None,
        checkpointer: Any = None,
        recursion_limit: int = DEFAULT_RECURSION_LIMIT,
        cache_control: Any = _FROM_CONFIG,
        search_log: Any = None,
    ):
        self.registry = registry
        # Where the turn's searches go for search eval sets (#1204), if
        # anywhere: a `services.search_log.SearchLog`.
        self.search_log = search_log
        self.model = model if model is not None else build_model()
        self.checkpointer = checkpointer if checkpointer is not None else MemorySaver()
        self.recursion_limit = recursion_limit
        # The marker for the system prompt. Taken from the configured model
        # rather than from `model`, which tests replace with a double.
        self.cache_control = (
            configured_cache_control() if cache_control is _FROM_CONFIG else cache_control
        )

    def _system_prompt(self, text: str) -> Union[str, SystemMessage]:
        """The system prompt, carrying the cache marker when there is one.

        The explicit marker gives the prefix every conversation shares (tools
        plus system prompt, ~6k tokens) a read point of its own, independent of
        whatever happens later in any one conversation.
        """
        if not self.cache_control:
            return text
        return SystemMessage(
            content=[{"type": "text", "text": text, "cache_control": self.cache_control}]
        )

    @staticmethod
    def _user_message(message: str, context: Optional[str]) -> Dict[str, Any]:
        """The user's message, with this turn's environment context in front.

        In the message rather than the system prompt because it changes every
        turn: anything that changes in the system prompt invalidates the cached
        conversation after it, whereas here it only adds to the end. Wrapped so
        the model can tell what NOUS added from what the user typed.
        """
        if not context:
            return {"role": "user", "content": message}
        return {
            "role": "user",
            "content": [environment_block(context), {"type": "text", "text": message}],
        }

    async def run(
        self,
        ctx: ToolContext,
        message: str,
        thread_id: str,
        system_prompt: str,
        on_step: Optional[Callable[[AgentStep], Awaitable[None]]] = None,
        interrupt_before: Optional[List[str]] = None,
        context: Optional[str] = None,
    ) -> AgentTurn:
        """Answer `message` as the holder of `ctx`.

        `system_prompt` must be the same text on every turn — it is cached.
        `context` is this turn's environment header; it travels with the user's
        message and stays in the conversation, so later turns' diffs are read
        against a baseline the model can still see.

        `interrupt_before` is the seam. It is unused while the toolset is
        read-only, but the checkpointer it depends on is already in place and
        threaded — so gating writes on human approval later is a caller-side
        change, not a rebuild.
        """
        graph = create_react_agent(
            self.model,
            bind_tools(self.registry, ctx),
            prompt=self._system_prompt(system_prompt),
            checkpointer=self.checkpointer,
            interrupt_before=interrupt_before,
            pre_model_hook=make_shrink_hook(self.cache_control),
        )

        config = {
            "configurable": {"thread_id": thread_id},
            "recursion_limit": self.recursion_limit,
        }

        turn = AgentTurn(answer="")
        answer: Optional[str] = None
        searches = self._search_tracker()

        async for update in graph.astream(
            {"messages": [self._user_message(message, context)]},
            config,
            stream_mode="updates",
        ):
            if not isinstance(update, dict):
                continue

            for node_output in update.values():
                if not isinstance(node_output, dict):
                    continue

                for msg in node_output.get("messages") or []:
                    if isinstance(msg, AIMessage):
                        turn.usage.add(getattr(msg, "usage_metadata", None))
                    step_or_answer = self._read(msg)
                    for step in step_or_answer.steps:
                        turn.steps.append(step)
                        self._track(searches, step)
                        if on_step is not None:
                            await on_step(step)
                    if step_or_answer.answer is not None:
                        answer = step_or_answer.answer

        turn.answer = answer if answer else NO_ANSWER
        self._log_searches(searches, answer)

        # Counts only, never content — this line is safe to leave on.
        logger.info("Turn usage (thread=%s): %s", thread_id, turn.usage.render())

        if not answer:
            logger.warning(
                "Agent turn produced no answer after %d steps (thread=%s)",
                len(turn.steps),
                thread_id,
            )

        return turn

    def _search_tracker(self) -> Optional[SearchTracker]:
        """A tracker for this turn's searches, when they are being logged."""
        if self.search_log is None or not self.search_log.enabled:
            return None
        return SearchTracker()

    @staticmethod
    def _track(searches: Optional[SearchTracker], step: AgentStep) -> None:
        # A log is not worth a turn: a tracker bug is a warning, not a failure.
        if searches is None:
            return
        try:
            searches.step(step)
        except Exception as exc:  # noqa: BLE001
            logger.warning("search tracking failed on a step: %s", exc)

    def _log_searches(self, searches: Optional[SearchTracker], answer: Optional[str]) -> None:
        """Write the turn's searches, under a random id that groups them.

        The id is minted here and nowhere else: it ties one answer's searches
        together without saying whose answer it was.
        """
        if searches is None:
            return
        try:
            searches.answer(answer)
            records = searches.records(uuid.uuid4().hex)
        except Exception as exc:  # noqa: BLE001
            logger.warning("search tracking failed at the end of a turn: %s", exc)
            return
        if records:
            self.search_log.write(records)

    @staticmethod
    def _read(msg: Any) -> "_Read":
        """Turn one streamed message into steps and possibly the answer."""
        if isinstance(msg, ToolMessage):
            return _Read(
                steps=[
                    AgentStep(
                        kind="tool_result",
                        tool=getattr(msg, "name", None),
                        tool_call_id=getattr(msg, "tool_call_id", None),
                        result=msg.content,
                    )
                ]
            )

        if not isinstance(msg, AIMessage):
            return _Read()

        # `.text`, never `.content`. On Anthropic, content is a LIST OF BLOCK
        # DICTS rather than a string — it reached Viewfinder as an array and
        # react-markdown rejected it with "Unexpected value [object Object] for
        # children prop" (#987). That fix lived in the file #988 deleted, so it
        # is re-established here rather than inherited.
        text = (msg.text or "").strip()
        tool_calls = getattr(msg, "tool_calls", None) or []

        if not tool_calls:
            # No tool calls means the model is done talking to itself.
            return _Read(answer=text)

        steps: List[AgentStep] = []

        # Reasoning stated alongside a tool call is worth surfacing — it is
        # the "why" behind the call the user is about to see.
        if text:
            steps.append(AgentStep(kind="thought", text=text))

        for call in tool_calls:
            steps.append(
                AgentStep(
                    kind="tool_call",
                    tool=call.get("name"),
                    tool_call_id=call.get("id"),
                    args=call.get("args") or {},
                )
            )

        return _Read(steps=steps)


@dataclass
class _Read:
    steps: List[AgentStep] = field(default_factory=list)
    answer: Optional[str] = None
