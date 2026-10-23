"""Bind #988's read tools to LangChain, for one turn and one credential.

The registry is process-wide and holds no identity; a `ToolContext` holds the
asking user's credential and scope. Binding therefore happens **per turn**, not
once at startup: two users' turns can be in flight at the same time, and a
toolset bound to a longer-lived context would answer one user's question in
another user's collection scope. That is the exact cross-user read the whole
#987/#988/#989 chain exists to prevent, so the short lifetime is the safety
property, not an inefficiency to optimize away.

Results are compacted here, at the one place they cross into the model's
context, and nowhere earlier: the registry still hands full rows to everything
else that reads through it (grounding, the definition generator). Here too
every answer is held to `MAX_RESULT_CHARS` (#999): the read tools page their
own lists, and `fit` catches whatever nobody shaped. And all of one turn's
answers together are held to `TURN_BUDGET_CHARS`: each stays in the turn's
history in full, so enough answers that each fit can still overflow it.
"""

import logging
from typing import Any, List, Optional

from langchain_core.tools import StructuredTool

from ..tools import Tool, ToolContext, ToolRegistry
from ..tools.shaping import MAX_RESULT_CHARS, TURN_BUDGET_CHARS, size_of
from ..transport.errors import PortalError
from .results import TOOL_ERROR_PREFIX, compact, fit

logger = logging.getLogger(__name__)

# What a tool answers once the turn has read all it may. Not a failure (it
# doesn't start with TOOL_ERROR): the reads worked, there is just no room left
# in this turn for more of them. Short enough that later turns keep it whole.
BUDGET_SPENT = (
    "This turn's reading budget is spent ({limit} characters of tool answers). "
    "Answer with what you have, or say that more is available and continue in "
    "the next turn."
)

# Below this, a cut answer would say almost nothing, so the call gets the note.
_SMALLEST_CUT = 2_000


class TurnBudget:
    """How much one turn's tool answers may hold together (#999).

    One per binding, and a binding is one turn of one user (see the module
    docstring), so nothing is shared between users or turns.
    """

    def __init__(self, chars: int = TURN_BUDGET_CHARS):
        self.limit = chars
        self.remaining = chars

    def take(self, result: Any) -> Any:
        """`result` as this turn can still afford it."""
        size = size_of(result)
        if size > self.remaining:
            if self.remaining < _SMALLEST_CUT:
                logger.warning("turn reading budget spent (%d characters)", self.limit)
                return BUDGET_SPENT.format(limit=self.limit)
            result = fit(result, self.remaining)
            size = size_of(result)
        self.remaining -= size
        return result


def _bind_one(
    tool: Tool, registry: ToolRegistry, ctx: ToolContext, budget: TurnBudget
) -> StructuredTool:
    async def call(**arguments):
        try:
            result = compact(await registry.invoke(tool.name, ctx, arguments))
            return budget.take(fit(result, MAX_RESULT_CHARS))
        except PortalError as exc:
            # Surfaced to the model rather than raised: a failed read is
            # frequently recoverable (a different tool, a narrower query), and
            # killing the turn on the first bad call wastes everything the
            # agent has already established. Logged at error level because the
            # model's own recovery must not be the only trace of it.
            logger.error("tool %s failed: %s", tool.name, exc)
            return f"{TOOL_ERROR_PREFIX}: {tool.name} failed: {exc}"

    call.__name__ = tool.name

    return StructuredTool(
        name=tool.name,
        description=tool.description,
        # StructuredTool accepts a raw JSON Schema dict, which is precisely
        # what a Tool already carries — so the registry stays the single
        # definition of every tool's shape and no schema is restated here.
        args_schema=tool.parameters,
        coroutine=call,
    )


def bind_tools(
    registry: ToolRegistry, ctx: ToolContext, budget: Optional[TurnBudget] = None
) -> List[StructuredTool]:
    """The registry's tools, bound to read as the holder of `ctx`, sharing one
    turn's reading budget."""
    budget = budget or TurnBudget()
    return [_bind_one(tool, registry, ctx, budget) for tool in registry.all()]
