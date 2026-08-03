"""Registry construction.

Two registries, because two consumers want different things:

  * `build_registry()` — reads only. What the definition generator and the
    smoke tests want: reach the graph as a user, change nothing. Deliberately
    NOT widened to include environment management, or generating a definition
    could move the user's screen as a side effect.
  * `build_agent_registry()` — reads plus environment management. What the
    conversational agent wants, because for it the environment is working
    memory rather than someone else's view (ADR-027).

One registry rather than two handed to the agent separately: it needs both
categories inside a single turn, and a tool it has to go looking for in another
namespace is a tool it will not use.
"""

from .registry import ToolRegistry
from .read_tools import READ_TOOLS
from .environment_tools import ENVIRONMENT_TOOLS


def build_registry() -> ToolRegistry:
    """Read-only tools. Safe for any consumer that must not cause effects."""
    return ToolRegistry(READ_TOOLS)


def build_agent_registry() -> ToolRegistry:
    """Reads plus environment management, for the conversational agent."""
    return ToolRegistry(READ_TOOLS + ENVIRONMENT_TOOLS)
