"""The document importer (#1273): one agent run that turns a document into a
script of graph method calls, checked by dry runs, for a person to review.

The model works with the run's tools (tools.py): it finds kinds, builds the
script step by step, dry-runs it and fixes what fails, the way the reference
import (#1274) was written by hand. Nothing is ever written: every call is a
read or a dry run, and the result is the script plus its last dry run.

Whatever stops the agent (it finishes, runs out of steps or time), the result
ends with a dry run of the script as it stands, so the reviewer always sees
what that script would write.
"""

import asyncio
import json
import logging
import time
from typing import Any, Dict, Optional

from langchain_core.callbacks import UsageMetadataCallbackHandler
from langchain_core.messages import AIMessage, SystemMessage
from langchain_core.tools import StructuredTool
from langgraph.errors import GraphRecursionError
from langgraph.prebuilt import create_react_agent

from ...agent.model import build_model, cache_control as configured_cache_control
from ...config import IMPORT_MODEL
from ...tools.registry import Tool
from ...transport.errors import PortalAuthError, PortalError
from ...transport.portal_rest import PortalRestClient
from .dry_run import summarize
from .menu import build_menu
from .prompt import build_document_message, build_system_prompt
from .tools import ImportRun, TokenSource, build_tools

logger = logging.getLogger(__name__)

# One tool round is two graph steps. The reference took ~115 steps; with
# searches, dry runs and fixes a run of a scene is a few hundred steps.
IMPORT_RECURSION_LIMIT = 500
IMPORT_TIMEOUT_SECONDS = 45 * 60
# A large add_steps call is a long tool call.
IMPORT_MAX_TOKENS = 16000
TRACE_TEXT = 400

# What create_react_agent answers, instead of raising, when the steps run out
# while the model still wants tools (langgraph 1.x).
OUT_OF_STEPS = "Sorry, need more steps to process this request."

_FROM_CONFIG = object()


class DocumentImporter:
    """Imports one document per `run`, reading as the holder of `token`."""

    def __init__(
        self,
        rest: PortalRestClient,
        token: TokenSource,
        collection_uid: Optional[int] = None,
        model: Any = None,
        model_name: str = IMPORT_MODEL,
        recursion_limit: int = IMPORT_RECURSION_LIMIT,
        timeout_seconds: float = IMPORT_TIMEOUT_SECONDS,
        cache_control: Any = _FROM_CONFIG,
    ):
        self.rest = rest
        self.token = token
        self.collection_uid = collection_uid
        self._model = model
        self.model_name = model_name
        self.recursion_limit = recursion_limit
        self.timeout_seconds = timeout_seconds
        self.cache_control = (
            configured_cache_control(model_name) if cache_control is _FROM_CONFIG else cache_control
        )

    @property
    def model(self) -> Any:
        if self._model is None:
            self._model = build_model(self.model_name, max_tokens=IMPORT_MAX_TOKENS)
        return self._model

    def _prompt(self, text: str):
        if not self.cache_control:
            return text
        return SystemMessage(content=[{"type": "text", "text": text, "cache_control": self.cache_control}])

    async def run(self, text: str, title: Optional[str] = None) -> Dict[str, Any]:
        started = time.monotonic()
        run = ImportRun(self.rest, self.token, self.collection_uid, source=title)
        menu, menu_uids = build_menu(await run.methods())
        run.seen |= menu_uids

        graph = create_react_agent(
            self.model,
            [bind(tool, run) for tool in build_tools(run)],
            prompt=self._prompt(build_system_prompt(menu)),
        )
        usage = UsageMetadataCallbackHandler()
        notes, stopped = "", "finished"
        try:
            state = await asyncio.wait_for(
                graph.ainvoke(
                    {"messages": [{"role": "user", "content": build_document_message(text, title)}]},
                    {"recursion_limit": self.recursion_limit, "callbacks": [usage]},
                ),
                timeout=self.timeout_seconds,
            )
            notes = final_text(state)
            if notes == OUT_OF_STEPS:
                notes, stopped = "", f"step limit ({self.recursion_limit})"
        except asyncio.TimeoutError:
            stopped = f"time limit ({self.timeout_seconds:.0f} s)"
        except GraphRecursionError:
            stopped = f"step limit ({self.recursion_limit})"
        logger.info("Import %s after %d tool calls: %s", stopped, len(run.trace), title or "")

        if run.steps and not run.dry_run_is_current():
            await run.dry_run()
        answer = run.last_dry_run or {}
        return {
            "steps": run.steps,
            "dryRun": summarize(answer) if answer else None,
            "dryRunAnswer": answer or None,
            "possibleMatches": run.possible_matches,
            "ambiguous": run.ambiguous,
            "resolutions": run.resolutions,
            "notes": notes,
            "stopped": stopped,
            "model": self.model_name,
            "collection": self.collection_uid,
            "toolCalls": len(run.trace),
            "dryRuns": run.dry_runs,
            "seconds": round(time.monotonic() - started),
            "usage": usage.usage_metadata,
            "trace": run.trace,
        }


def bind(tool: Tool, run: ImportRun) -> StructuredTool:
    """A run tool as a LangChain tool: one call at a time, traced, and a failed
    Portal call answered to the model as an error it can work around. A refused
    credential stops the run: nothing after it could work."""

    async def call(**arguments):
        async with run.lock:
            try:
                result = await tool.handler(None, **arguments)
            except PortalAuthError:
                raise
            except PortalError as exc:
                logger.error("import tool %s failed: %s", tool.name, exc)
                result = {"error": f"{tool.name} failed: {exc}"}
            text = json.dumps(result, ensure_ascii=False)
            run.trace.append({"tool": tool.name, "args": _clip(json.dumps(arguments, ensure_ascii=False)),
                              "result": _clip(text)})
            return text

    call.__name__ = tool.name
    return StructuredTool(name=tool.name, description=tool.description, args_schema=tool.parameters, coroutine=call)


def final_text(state: Dict[str, Any]) -> str:
    for msg in reversed(state.get("messages") or []):
        if isinstance(msg, AIMessage) and not getattr(msg, "tool_calls", None):
            return (msg.text or "").strip()
    return ""


def _clip(text: str) -> str:
    return text if len(text) <= TRACE_TEXT else text[: TRACE_TEXT - 1] + "…"
