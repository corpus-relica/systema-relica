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
from src.environment import EnvironmentTracker
from src.tools import ToolContext, build_registry
from src.transport import PortalRestClient, PortalSessionManager

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Portal is the only service NOUS talks to (ADR-026). One authenticated
# session per user, one REST client for tool calls.
portal_sessions = PortalSessionManager()
portal_rest = PortalRestClient()
tools = build_registry()

# Environment awareness, per user.
environments = {}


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

        The agent itself is #989. Until it lands, this establishes the session
        and answers with what it can actually see, which is the honest state of
        the system and exercises the whole transport end to end.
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
            await tracker.reconcile(portal_rest, jwt)

            diff = tracker.diff_since(0)

            # PR 3 (#989) replaces this with the actual agent loop. Answering
            # explicitly beats raising: the transport is live and worth being
            # able to exercise, and a stack trace would misreport a deliberate
            # gap as a fault.
            answer = (
                "The NOUS agent is being rebuilt (#989), so I cannot reason "
                "about that yet. The connection is working though — I am "
                f"reading as user {session.scope.user_id} across "
                f"{len(session.scope.visible_collections)} collections, with "
                f"{len(tools.names())} tools available. "
                f"Environment: {diff.summary()}"
            )

            await nous_socketio_server.send_final_answer(
                client_id, answer, request_id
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

    # Register definition generator with Socket.IO server
    nous_socketio_server.set_definition_generator(
        definition_generator.generate_definition
    )

    # No service connections at boot. Portal starts AFTER NOUS in the
    # documented startup order, and sessions are per-user anyway — they are
    # established lazily on the first request that carries a credential.
    print(f"NOUS ready. Portal: {PORTAL_URL}. Tools: {len(tools.names())}.")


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
