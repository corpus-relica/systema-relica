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
else that reads through it (grounding, the definition generator).
"""

import logging
from typing import List

from langchain_core.tools import StructuredTool

from ..tools import Tool, ToolContext, ToolRegistry
from ..transport.errors import PortalError
from .results import TOOL_ERROR_PREFIX, compact

logger = logging.getLogger(__name__)


def _bind_one(tool: Tool, registry: ToolRegistry, ctx: ToolContext) -> StructuredTool:
    async def call(**arguments):
        try:
            return compact(await registry.invoke(tool.name, ctx, arguments))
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


def bind_tools(registry: ToolRegistry, ctx: ToolContext) -> List[StructuredTool]:
    """The registry's tools, bound to read as the holder of `ctx`."""
    return [_bind_one(tool, registry, ctx) for tool in registry.all()]
