"""Which model the agent runs on, whether its prompts are cached, and whether
traces leave the machine.

Both of these were previously decided in `src/agent/nous_agent.py`, which #988
deleted along with the rest of the legacy agent. The model default is not
merely restated here — it was a live bug fix (#987, commit `dd32a7a7`) that
went away with its file, so re-establishing it is required rather than
cosmetic.
"""

import logging
import os
from typing import Any, Dict, Optional

from langchain.chat_models import init_chat_model

logger = logging.getLogger(__name__)

# The agent model as an `init_chat_model` spec, "<provider>:<model>".
#
# This previously hardcoded `anthropic:claude-3-7-sonnet-latest`, which has
# been retired and 404s on every call — meaning the Anthropic path in this
# agent had effectively NEVER run, and every code path downstream of a
# successful Anthropic response was unexercised. Anything here that assumes a
# response shape should be treated as unproven until it has actually run.
DEFAULT_AGENT_MODEL = "anthropic:claude-sonnet-5"

# Overridable so the tier can change without a code edit — a stronger model for
# harder reasoning, or a Groq model to trade quality for latency during a cost
# A/B once the prompts are stable.
MODEL_ENV_VAR = "NOUS_AGENT_MODEL"

# Temperature is NOT set by default, and that is not an oversight.
#
# Current Anthropic models REJECT it outright — `claude-sonnet-5` answers a
# request carrying one with HTTP 400, "`temperature` is deprecated for this
# model" — so a low default, however sensible it sounds for tool-use
# discipline, makes the default model unusable. Found by running the golden
# questions against the real API, which is precisely the "the Anthropic path
# had never actually run" class of bug #987 warned this issue to expect.
#
# Still settable for providers that do accept it (Groq, OpenAI) via
# NOUS_AGENT_TEMPERATURE, which is opt-in for exactly that reason.
TEMPERATURE_ENV_VAR = "NOUS_AGENT_TEMPERATURE"

# LangSmith is opt-in, and the gate is ours rather than LangSmith's own.
#
# Traces carry conversation content and collection-scoped graph data to a third
# party, so the presence of an API key must not by itself constitute consent to
# export it. `packages_py/nous/.env` sets `LANGCHAIN_TRACING_V2=true`, and that
# file is currently never loaded (see the note in `config.py`) — but relying on
# a broken loader to keep tracing off is not a control. This flag is, and it
# actively forces the LangSmith variables off unless it is set.
TRACING_ENV_VAR = "NOUS_LANGSMITH_TRACING"

# Prompt caching, Anthropic only.
#
# Every model call in a turn re-sends the tool list, the system prompt and the
# whole conversation so far. Uncached, all of it bills at the full input price
# on every step; cached, whatever was sent before bills at about a tenth. Two
# markers do it: an explicit one on the system prompt, so the prefix every user
# shares has a read point of its own, and the request-level automatic one,
# which moves to the end of the conversation as it grows.
#
# The lifetime defaults to five minutes, which covers the steps within a turn.
# `NOUS_CACHE_TTL=1h` keeps a conversation warm across longer pauses between a
# user's messages, at twice the price for each write instead of 1.25 times.
CACHE_TTL_ENV_VAR = "NOUS_CACHE_TTL"

_TRUTHY = {"1", "true", "yes", "on"}


def agent_model_name() -> str:
    """The configured model spec."""
    return os.getenv(MODEL_ENV_VAR) or DEFAULT_AGENT_MODEL


def model_provider(name: Optional[str] = None) -> str:
    """The provider part of a model spec, as `init_chat_model` reads it."""
    name = name if name is not None else agent_model_name()
    if ":" in name:
        return name.split(":", 1)[0].strip().lower()
    # `init_chat_model` infers Anthropic from a bare `claude-…` name.
    return "anthropic" if name.startswith("claude") else ""


def cache_control(name: Optional[str] = None) -> Optional[Dict[str, str]]:
    """The cache marker for the configured model, or None where it has none.

    None for every other provider: the marker is an Anthropic request field,
    and another provider would reject or misread it.
    """
    if model_provider(name) != "anthropic":
        return None

    marker = {"type": "ephemeral"}
    ttl = (os.getenv(CACHE_TTL_ENV_VAR) or "").strip().lower()
    if ttl == "1h":
        marker["ttl"] = "1h"
    elif ttl not in ("", "5m"):
        logger.warning(
            "%s=%r is not 5m or 1h; using the five-minute cache", CACHE_TTL_ENV_VAR, ttl
        )
    return marker


def tracing_enabled() -> bool:
    return (os.getenv(TRACING_ENV_VAR) or "").strip().lower() in _TRUTHY


def configure_tracing() -> bool:
    """Force LangSmith on or off from our own flag. Returns whether it is on.

    Written explicitly in BOTH directions on purpose. LangSmith reads its
    settings from the ambient environment, so leaving the off case implicit
    would mean an inherited `LANGCHAIN_TRACING_V2=true` — from a shell, a
    process manager, or a future `.env` fix — silently starts shipping user
    conversations off the box with nothing in the code to point at.
    """
    enabled = tracing_enabled()
    value = "true" if enabled else "false"

    # Both spellings: the variable was renamed and either can still win
    # depending on the langsmith version in play.
    os.environ["LANGCHAIN_TRACING_V2"] = value
    os.environ["LANGSMITH_TRACING"] = value

    if enabled:
        if not (os.getenv("LANGCHAIN_API_KEY") or os.getenv("LANGSMITH_API_KEY")):
            logger.warning(
                "%s is set but no LangSmith API key is present; traces will "
                "not be recorded",
                TRACING_ENV_VAR,
            )
        else:
            logger.info(
                "LangSmith tracing ENABLED — conversation content and graph "
                "data will be sent to LangSmith"
            )

    return enabled


def agent_temperature() -> Optional[float]:
    """The configured temperature, or None to leave it unset."""
    raw = (os.getenv(TEMPERATURE_ENV_VAR) or "").strip()
    if not raw:
        return None
    try:
        return float(raw)
    except ValueError:
        logger.warning(
            "%s=%r is not a number; leaving temperature unset", TEMPERATURE_ENV_VAR, raw
        )
        return None


def build_model(name: Optional[str] = None, **kwargs: Any):
    """The chat model the agent runs on, or the model `name` (a job with a
    setting of its own, e.g. the document importer's NOUS_IMPORT_MODEL)."""
    configure_tracing()

    name = name or agent_model_name()

    temperature = agent_temperature()
    if temperature is not None and "temperature" not in kwargs:
        kwargs["temperature"] = temperature

    # The request-level automatic marker. The explicit one on the system
    # prompt is placed by the agent, which is where the prompt is assembled.
    marker = cache_control(name)
    if marker is not None:
        model_kwargs = dict(kwargs.get("model_kwargs") or {})
        model_kwargs.setdefault("cache_control", marker)
        kwargs["model_kwargs"] = model_kwargs

    logger.info(
        "Agent model: %s (prompt caching %s)",
        name,
        f"on, {marker.get('ttl', '5m')}" if marker else "off",
    )
    return init_chat_model(name, **kwargs)
