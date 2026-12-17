"""Tools over the Relica knowledge graph, via Portal.

Declarative (name + JSON Schema + handler) and decoupled from any agent loop,
so anything that needs to reach the graph as a user can use them — the agent
(#989) is only one consumer.

Two categories, and the distinction is load-bearing (ADR-027):

  * **Reads** (`READ_TOOLS`) — answer questions, change nothing.
  * **Environment management** (`ENVIRONMENT_TOOLS`) — change what one user has
    loaded and selected. Not graph writes: reversible, private to that user,
    and already theirs to do by hand.

Graph writes are neither, and are absent.
"""

from .registry import Tool, ToolContext, ToolRegistry, tool
from .read_tools import READ_TOOLS
from .environment_tools import ENVIRONMENT_TOOLS
from .build import build_agent_registry, build_registry

__all__ = [
    "Tool",
    "ToolContext",
    "ToolRegistry",
    "tool",
    "READ_TOOLS",
    "ENVIRONMENT_TOOLS",
    "build_registry",
    "build_agent_registry",
]
