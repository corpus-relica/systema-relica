"""The NOUS agent (#989).

Sits on top of #988's transport and tool layer and reaches the graph only
through it — which means only through Portal, only as the asking user, and only
in that user's collection scope (ADR-026).
"""

from .model import (
    DEFAULT_AGENT_MODEL,
    MODEL_ENV_VAR,
    TRACING_ENV_VAR,
    agent_model_name,
    build_model,
    configure_tracing,
    tracing_enabled,
)
from .agent import NO_ANSWER, AgentStep, AgentTurn, NOUSAgent, TurnUsage
from .context import TurnContext
from .grounding import (
    QUINTESSENTIAL_ROOTS,
    GraphGrounding,
    GroundingResolver,
    grounding_resolver,
)
from .progress import PROGRESS_EVENT, ProgressEmitter, summarize, to_event
from .prompt import build_system_prompt
from .tool_bridge import TOOL_ERROR_PREFIX, bind_tools

__all__ = [
    "DEFAULT_AGENT_MODEL",
    "MODEL_ENV_VAR",
    "TRACING_ENV_VAR",
    "agent_model_name",
    "build_model",
    "configure_tracing",
    "tracing_enabled",
    "TOOL_ERROR_PREFIX",
    "bind_tools",
    "build_system_prompt",
    "QUINTESSENTIAL_ROOTS",
    "GraphGrounding",
    "GroundingResolver",
    "grounding_resolver",
    "NOUSAgent",
    "AgentStep",
    "AgentTurn",
    "TurnUsage",
    "NO_ANSWER",
    "TurnContext",
    "ProgressEmitter",
    "PROGRESS_EVENT",
    "summarize",
    "to_event",
]
