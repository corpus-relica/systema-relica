"""A declarative tool registry.

Tools are data — name, JSON Schema, handler — not methods on an agent. That
separation is deliberate: the agent loop is #989's, but the tool layer is
useful on its own (smoke tests, the definition generator, anything else that
needs to read the graph as a user), and none of those should have to
instantiate an LLM to do it.

No tool here writes to the GRAPH: no fact submission, no method invocation, not
even dry-run. #995 added environment management — loading, unloading, selecting
— which mutates the user's working set but not the shared knowledge, and is a
different category for exactly that reason (ADR-027). Graph writes remain
#992's, and nothing here is precedent for them.
"""

import logging
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Dict, List, Optional

from ..transport import PortalRestClient
from ..transport.errors import PortalError
from ..uids import UID_DESCRIPTION, is_uid, not_a_uid_message

logger = logging.getLogger(__name__)


@dataclass
class ToolContext:
    """Who a tool call is being made as.

    The credential travels with the CALL, never with the registry or the
    client. Two users' turns can be in flight at once and each must read in
    its own collection scope — a context held anywhere longer-lived would let
    one user's scope answer another user's question.
    """

    rest: PortalRestClient
    jwt: str
    user_id: Optional[str] = None
    environment_id: Optional[str] = None


@dataclass
class Tool:
    name: str
    description: str
    parameters: Dict[str, Any]  # JSON Schema for the arguments object
    handler: Callable[..., Awaitable[Any]]

    def schema(self) -> Dict[str, Any]:
        """The shape LLM tool-binding wants. Consumed by #989."""
        return {
            "name": self.name,
            "description": self.description,
            "parameters": self.parameters,
        }


class ToolRegistry:
    def __init__(self, tools: List[Tool] = None):
        self._tools: Dict[str, Tool] = {}
        for tool in tools or []:
            self.register(tool)

    def register(self, tool: Tool) -> None:
        if tool.name in self._tools:
            raise ValueError(f"Duplicate tool name: {tool.name}")
        self._tools[tool.name] = tool

    def get(self, name: str) -> Tool:
        try:
            return self._tools[name]
        except KeyError:
            raise KeyError(
                f"Unknown tool '{name}'. Available: {', '.join(sorted(self._tools))}"
            ) from None

    def names(self) -> List[str]:
        return sorted(self._tools)

    def all(self) -> List[Tool]:
        return [self._tools[name] for name in self.names()]

    def schemas(self) -> List[Dict[str, Any]]:
        return [tool.schema() for tool in self.all()]

    async def invoke(
        self, name: str, ctx: ToolContext, arguments: Dict[str, Any] = None
    ) -> Any:
        tool = self.get(name)
        args = arguments or {}
        logger.debug("tool %s(%s)", name, ", ".join(sorted(args)))
        check_uid_arguments(tool, args)
        return await tool.handler(ctx, **args)


class ToolArgumentError(PortalError):
    """A tool was called with an argument it can't send, e.g. a UID as a number.

    A `PortalError`, so the tool bridge answers it to the model as a failed call
    (which it can correct) instead of ending the turn."""


def check_uid_arguments(tool: Tool, args: Dict[str, Any]) -> None:
    """Refuse a UID argument that isn't UID text (#36).

    Never converted: Portal refuses a UID sent as a JSON number (#32), and a
    quiet `str(730044)` here would hide a model that has the format wrong. The
    message says how to send it, so the model can call again."""
    properties = tool.parameters.get("properties", {})
    for key, value in args.items():
        schema = properties.get(key)
        if value is None or not isinstance(schema, dict):
            continue
        if is_uid_schema(schema) and not is_uid(value):
            raise ToolArgumentError(not_a_uid_message(key, value))
        if is_uid_schema(schema.get("items")):
            if not isinstance(value, list):
                raise ToolArgumentError(f"{key} must be a list of UIDs. {UID_DESCRIPTION}")
            for item in value:
                if not is_uid(item):
                    raise ToolArgumentError(not_a_uid_message(f"each of {key}", item))


def tool(
    name: str,
    description: str,
    properties: Dict[str, Any] = None,
    required: List[str] = None,
) -> Callable:
    """Declare a handler as a tool.

    Wraps the JSON Schema boilerplate so a tool definition reads as its
    description plus its parameters, which is the part worth reviewing.
    """

    def decorate(handler: Callable[..., Awaitable[Any]]) -> Tool:
        return Tool(
            name=name,
            description=description,
            parameters={
                "type": "object",
                "properties": properties or {},
                "required": required or [],
            },
            handler=handler,
        )

    return decorate


def uid_param(description: str) -> Dict[str, Any]:
    """A UID parameter: text, described with what a UID looks like (#36).

    The registry knows a UID parameter by that wording (`is_uid_schema`) and
    refuses a value that isn't UID text, so every UID parameter is made here."""
    return {"type": "string", "description": f"{description} {UID_DESCRIPTION}"}


def uids_param(description: str) -> Dict[str, Any]:
    """A list of UIDs, each one text."""
    return {"type": "array", "items": uid_param("A UID."), "description": description}


def is_uid_schema(schema: Any) -> bool:
    return (
        isinstance(schema, dict)
        and schema.get("type") == "string"
        and str(schema.get("description", "")).endswith(UID_DESCRIPTION)
    )


# Reusable parameter fragments — UIDs are the graph's universal currency, so
# describing them once keeps the descriptions consistent across tools.
UID_PARAM = uid_param("The UID of the entity (a Relica entity identifier).")
