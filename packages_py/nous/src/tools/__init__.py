"""Read-only tools over the Relica knowledge graph, via Portal.

Declarative (name + JSON Schema + handler) and decoupled from any agent loop,
so anything that needs to read the graph as a user can use them — the agent
(#989) is only one consumer.
"""

from .registry import Tool, ToolContext, ToolRegistry, tool
from .read_tools import READ_TOOLS, build_registry

__all__ = [
    "Tool",
    "ToolContext",
    "ToolRegistry",
    "tool",
    "READ_TOOLS",
    "build_registry",
]
