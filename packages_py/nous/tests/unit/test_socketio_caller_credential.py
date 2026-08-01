"""The caller's credential reaches the handler (#988).

#987 put `auth: {jwt}` on the wire; nothing on the Python side read it. Without
that credential NOUS has no identity to read as, and under collection-scoping
default-deny its reads come back EMPTY rather than failing — the failure mode
this whole revival exists to fix. So "the jwt arrives" is worth pinning
explicitly, not inferring from the transport working.

Sibling of `test_socketio_request_correlation.py`: same threading mechanism,
different reason for existing (that one is routing, this one is authorization).
"""

import pytest
from unittest.mock import AsyncMock

from src.server.socketio_server import NOUSSocketIOServer

# The ini is inert — it uses a `[tool:pytest]` header, so `asyncio_mode = auto`
# never applies and pytest runs STRICT. See PROJECT_LORE.md.
pytestmark = pytest.mark.asyncio

JWT_ARG = 5  # position of `jwt` in the handler signature


@pytest.fixture
def server():
    srv = NOUSSocketIOServer()
    srv.sio.emit = AsyncMock()
    return srv


class TestCallerCredentialThreading:
    async def test_jwt_reaches_the_handler(self, server):
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {
                "message": "what is a physical object?",
                "userId": "7",
                "context": {"environmentId": 12},
                "requestId": "req-abc",
                "auth": {"jwt": "header.payload.signature"},
            },
            "sid-1",
        )

        handler.assert_awaited_once_with(
            "7", 12, "what is a physical object?", "sid-1", "req-abc",
            "header.payload.signature",
        )

    async def test_missing_auth_threads_none(self, server):
        # Pre-#987 Portal builds send no `auth` at all. The handler decides how
        # to react; the transport must not raise on the way there.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "hi", "userId": "7"}, "sid-1"
        )

        assert handler.await_args.args[JWT_ARG] is None

    async def test_auth_present_but_empty_threads_none(self, server):
        # `auth: {}` must not KeyError — it means the same thing as no auth.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "hi", "userId": "7", "auth": {}}, "sid-1"
        )

        assert handler.await_args.args[JWT_ARG] is None

    async def test_auth_explicitly_null_threads_none(self, server):
        # `auth: null` serializes from an absent optional on the TS side.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "hi", "userId": "7", "auth": None}, "sid-1"
        )

        assert handler.await_args.args[JWT_ARG] is None

    async def test_two_requests_on_one_sid_keep_their_own_credentials(self, server):
        # The same reason correlation ids cannot live in a sid-keyed map:
        # Portal<->NOUS is ONE socket, so two users' requests share a sid. A
        # cached-per-sid credential would let one user read as another.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "from A", "userId": "7", "auth": {"jwt": "jwt-A"}}, "sid-1"
        )
        await server.handle_process_chat_input(
            {"message": "from B", "userId": "8", "auth": {"jwt": "jwt-B"}}, "sid-1"
        )

        assert handler.await_args_list[0].args[JWT_ARG] == "jwt-A"
        assert handler.await_args_list[1].args[JWT_ARG] == "jwt-B"

    async def test_credential_is_not_echoed_to_the_client(self, server):
        # The ack goes back over the Portal socket. A credential must never
        # ride outbound, even into a field nothing reads today.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        ack = await server.handle_process_chat_input(
            {
                "message": "hi",
                "userId": "7",
                "auth": {"jwt": "header.payload.signature"},
            },
            "sid-1",
        )

        assert "header.payload.signature" not in repr(ack)
