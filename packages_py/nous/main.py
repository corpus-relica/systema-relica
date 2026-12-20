from rich import print
import asyncio
import logging
from aiohttp import web

from src.config import *

from src.server import nous_socketio_server
from src.request_log import exception_trace, request_label
from src.server.socketio_server import SESSION_SUGGEST
from src.server.health import register_health_routes
from src.services.definition_generator import definition_generator
from src.services.search_log import SearchLog
from src.services.session_suggester import SessionSuggester, SuggestionError
from src.environment import EnvironmentTracker
from src.tools import ToolContext, build_agent_registry, build_registry
from src.transport import PortalRestClient, PortalSessionManager
from src.agent import (
    NOUSAgent,
    ProgressEmitter,
    TurnContext,
    build_system_prompt,
    grounding_resolver,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

portal_sessions = PortalSessionManager()
portal_rest = PortalRestClient()
tools = build_agent_registry()

environments = {}

turn_contexts = {}

_agent = None


def agent() -> NOUSAgent:
    global _agent
    if _agent is None:
        _agent = NOUSAgent(registry=tools, search_log=SearchLog(NOUS_SEARCH_LOG))
    return _agent


_session_suggester = None


def session_suggester() -> SessionSuggester:
    global _session_suggester
    if _session_suggester is None:
        _session_suggester = SessionSuggester(registry=build_registry())
    return _session_suggester


async def handle_session_suggest(user_id, session_id, view_model, jwt):
    """Proposals for a modelling session's current step, read as its owner.

    The credential rides in the ToolContext for this run only; the model never
    sees it and nothing keeps it.
    """
    ctx = ToolContext(rest=portal_rest, jwt=jwt, user_id=str(user_id))
    try:
        return await session_suggester().suggest(view_model, ctx)
    except SuggestionError:
        raise
    except Exception as e:
        label = request_label(SESSION_SUGGEST, user_id, session_id=session_id)
        logger.error(f"{label} failed: {exception_trace(e)}")
        raise SuggestionError(
            f"NOUS could not suggest anything for this step: {e}"
        ) from e


async def environment_for(user_id: str, session) -> EnvironmentTracker:
    """The tracker for this user, subscribed to their event stream."""
    tracker = environments.get(str(user_id))
    if tracker is None:
        tracker = EnvironmentTracker(
            environment_id=session.scope.environment_id if session.scope else None
        )
        tracker.subscribe(session)
        environments[str(user_id)] = tracker
    return tracker


def turn_context_for(user_id: str, tracker) -> TurnContext:
    context = turn_contexts.get(str(user_id))
    if context is None:
        context = TurnContext(tracker)
        turn_contexts[str(user_id)] = context
    return context


async def main():
    print("RELICA :: NOUS :: STARTING UP....")

    async def handle_user_input(
        user_id,
        env_id,
        message,
        client_id: str,
        request_id: str = None,
        jwt: str = None,
    ):
        """Handle user input received via WebSocket.

        `request_id` is Portal's correlation id (#987), threaded through
        untouched so the answer can be routed back to the client that asked.
        It is deliberately NOT passed to the agent — it is transport
        bookkeeping, not context.

        `jwt` is the asking user's own credential (#988). Everything NOUS reads
        it reads as that user, through Portal, in that user's collection scope.
        It is never given to the agent — it rides in the ToolContext, so the
        tools read as the user without the model ever seeing a credential.
        """
        if not jwt:
            await nous_socketio_server.send_error_message(
                client_id,
                "NOUS needs an authenticated user session to read the graph.",
                request_id,
            )
            return

        try:
            session = await portal_sessions.session_for(user_id, jwt)
            tracker = await environment_for(user_id, session)

            await tracker.reconcile(portal_rest, jwt)

            ctx = ToolContext(
                rest=portal_rest,
                jwt=jwt,
                user_id=str(user_id),
                environment_id=(
                    session.scope.environment_id if session.scope else None
                ),
            )

            grounding = await grounding_resolver.get(tools, ctx)

            turn_context = turn_context_for(user_id, tracker)

            turn = await agent().run(
                ctx=ctx,
                message=message,
                thread_id=str(user_id),
                system_prompt=build_system_prompt(grounding=grounding.render()),
                context=turn_context.header(session.scope),
                on_step=ProgressEmitter(
                    nous_socketio_server, client_id, request_id
                ),
            )

            await nous_socketio_server.send_final_answer(
                client_id, turn.answer, request_id
            )
        except Exception as e:
            label = request_label("process-chat-input", user_id, request_id)
            logger.error(f"{label} failed: {exception_trace(e)}")
            await nous_socketio_server.send_error_message(
                client_id, f"An error occurred: {e}", request_id
            )

    nous_socketio_server.set_nous_handler(handle_user_input)

    nous_socketio_server.set_session_suggester(handle_session_suggest)

    nous_socketio_server.set_definition_generator(
        definition_generator.generate_definition
    )

    from src.agent import agent_model_name, tracing_enabled

    print(
        f"NOUS ready. Portal: {PORTAL_URL}. Tools: {len(tools.names())}. "
        f"Model: {agent_model_name()}. "
        f"LangSmith: {'on' if tracing_enabled() else 'off'}."
    )


if __name__ == "__main__":
    app = web.Application()

    register_health_routes(app, PORTAL_URL, portal_sessions)

    nous_socketio_server.sio.attach(app)

    async def init_app():
        asyncio.create_task(main())
        return app

    web.run_app(init_app(), host=NOUS_HOST, port=NOUS_PORT)
