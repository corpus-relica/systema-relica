#!/usr/bin/env python3

from rich import print
import asyncio
import logging
from aiohttp import web

# Import config first to load environment variables
from src.config import *

from src.server import nous_socketio_server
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

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Portal is the only service NOUS talks to (ADR-026). One authenticated
# session per user, one REST client for tool calls.
portal_sessions = PortalSessionManager()
portal_rest = PortalRestClient()
tools = build_agent_registry()

# Environment awareness, per user.
environments = {}

# Where each user's conversation last looked, so "since your last message"
# means something. Separate from the tracker: the tracker records the
# environment's whole history, and a conversation's position in it is not its
# business.
turn_contexts = {}

# One agent for the process. The model and the conversation checkpointer are
# shared; the TOOLS are bound per turn, because they carry the asking user's
# credential. Constructed lazily so importing this module does not require an
# API key — the health endpoint and the socket server must come up regardless.
_agent = None


def agent() -> NOUSAgent:
    global _agent
    if _agent is None:
        _agent = NOUSAgent(registry=tools, search_log=SearchLog(NOUS_SEARCH_LOG))
    return _agent


# Modelling session proposals (#1170). Its own registry, reads only: a
# suggestion must not write to the graph or move the person's screen, so it
# does not get the agent's environment tools. Lazy for the same reason as the
# agent.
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
        logger.error(
            f"Suggesting for session '{session_id}' failed: {e}", exc_info=True
        )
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
        logger.info(
            f"Handling input for user '{user_id}', env '{env_id}', "
            f"client '{client_id}': '{message}'"
        )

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

            # Reconcile every turn: the event stream is an accelerator, not the
            # source of truth, so anything missed during a reconnect heals here.
            # Done BEFORE the header is built, or the agent would reason about
            # a stale picture of what the user is looking at.
            await tracker.reconcile(portal_rest, jwt)

            ctx = ToolContext(
                rest=portal_rest,
                jwt=jwt,
                user_id=str(user_id),
                environment_id=(
                    session.scope.environment_id if session.scope else None
                ),
            )

            # First credentialed turn pays for the graph lookups; every turn
            # after reads the cache (ADR-026 leaves nothing to read with at
            # boot, so this cannot happen at startup).
            grounding = await grounding_resolver.get(tools, ctx)

            turn_context = turn_context_for(user_id, tracker)

            turn = await agent().run(
                ctx=ctx,
                message=message,
                # Threaded per user, matching how sessions and trackers are
                # keyed — this is what carries conversation history.
                thread_id=str(user_id),
                # The same text every turn, so it stays cached; what changes
                # per turn travels with the message as `context` instead.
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
            logger.error(
                f"Failed handling input for user '{user_id}', "
                f"client '{client_id}': {e}",
                exc_info=True,
            )
            await nous_socketio_server.send_error_message(
                client_id, f"An error occurred: {e}", request_id
            )

    # Register async handler with Socket.IO server
    nous_socketio_server.set_nous_handler(handle_user_input)

    # Modelling session proposals (#1170)
    nous_socketio_server.set_session_suggester(handle_session_suggest)

    # Register definition generator with Socket.IO server
    nous_socketio_server.set_definition_generator(
        definition_generator.generate_definition
    )

    # No service connections at boot. Portal starts AFTER NOUS in the
    # documented startup order, and sessions are per-user anyway — they are
    # established lazily on the first request that carries a credential.
    from src.agent import agent_model_name, tracing_enabled

    print(
        f"NOUS ready. Portal: {PORTAL_URL}. Tools: {len(tools.names())}. "
        f"Model: {agent_model_name()}. "
        f"LangSmith: {'on' if tracing_enabled() else 'off'}."
    )


if __name__ == "__main__":
    # Create aiohttp app for Socket.IO
    app = web.Application()

    # HTTP health, registered BEFORE socket.io attaches so the route is not
    # shadowed by the socket.io catch-all.
    register_health_routes(app, PORTAL_URL, portal_sessions)

    # Attach Socket.IO to aiohttp app
    nous_socketio_server.sio.attach(app)

    async def init_app():
        # Start main async function
        asyncio.create_task(main())
        return app

    # Run aiohttp server
    web.run_app(init_app(), host=NOUS_HOST, port=NOUS_PORT)
