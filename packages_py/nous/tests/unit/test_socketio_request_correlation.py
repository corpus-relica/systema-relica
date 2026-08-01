"""Correlation-id echo on chat replies (#987).

Portal<->NOUS is a SINGLE socket shared by every user, so `sid` cannot identify
who asked. The correlation id Portal mints and NOUS echoes is the only thing
that lets Portal deliver an answer to the one client that asked instead of
broadcasting it to all of them.

These tests pin the echo. The routing that consumes it lives on the Portal side
(`nous-websocket-client.service.spec.ts`).
"""

import pytest
from unittest.mock import AsyncMock

from src.server.socketio_server import NOUSSocketIOServer

# Marked explicitly rather than relying on `asyncio_mode = auto` in pytest.ini:
# that file uses a `[tool:pytest]` header (the setup.cfg form), so pytest finds
# the file but parses none of its options and runs in STRICT mode. Marking here
# keeps these tests working either way.
pytestmark = pytest.mark.asyncio


@pytest.fixture
def server():
    """A server whose outbound emit is captured rather than sent."""
    srv = NOUSSocketIOServer()
    srv.sio.emit = AsyncMock()
    return srv


def emitted(server):
    """The payload dict NOUS put on the wire, as Portal will receive it."""
    args, kwargs = server.sio.emit.call_args
    event, envelope = args[0], args[1]
    return event, envelope, kwargs.get("room")


class TestRequestCorrelationEcho:
    async def test_final_answer_echoes_request_id(self, server):
        await server.send_final_answer("sid-1", "an answer", "req-abc")

        event, envelope, room = emitted(server)

        assert event == "nous.chat/response"
        assert room == "sid-1"
        # Portal reads this off `payload.data.requestId` — the envelope's
        # `data` key is what send_to_client wraps the payload in.
        assert envelope["data"]["requestId"] == "req-abc"
        assert envelope["data"]["response"] == "an answer"

    async def test_error_echoes_request_id(self, server):
        await server.send_error_message("sid-1", "it broke", "req-abc")

        event, envelope, room = emitted(server)

        assert event == "nous.chat/error"
        assert room == "sid-1"
        assert envelope["data"]["requestId"] == "req-abc"
        assert envelope["data"]["error"] == "it broke"

    async def test_omits_request_id_when_absent(self, server):
        # Portal falls back to broadcasting when it cannot correlate, so an
        # answer with no id must still be well-formed rather than carry a null.
        await server.send_final_answer("sid-1", "an answer")

        _, envelope, _ = emitted(server)

        assert "requestId" not in envelope["data"]
        assert envelope["data"]["response"] == "an answer"

    async def test_request_id_is_optional_on_both_senders(self, server):
        # Callers predating #987 pass two positional args; they must keep working.
        await server.send_final_answer("sid-1", "answer")
        await server.send_error_message("sid-1", "error")


class TestRequestIdThreading:
    async def test_chat_input_threads_request_id_to_the_handler(self, server):
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {
                "message": "what is a physical object?",
                "userId": "7",
                "context": {"environmentId": 12},
                "requestId": "req-abc",
            },
            "sid-1",
        )

        # Trailing None is the caller credential (#988) — absent here.
        handler.assert_awaited_once_with(
            "7", 12, "what is a physical object?", "sid-1", "req-abc", None
        )

    async def test_missing_request_id_threads_none(self, server):
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "hi", "userId": "7"}, "sid-1"
        )

        handler.assert_awaited_once_with("7", 1, "hi", "sid-1", None, None)

    async def test_two_requests_on_one_sid_keep_their_own_ids(self, server):
        # The reason a sid -> requestId map would NOT work: Portal is one
        # socket, so concurrent requests share a sid and would overwrite each
        # other. The id must travel with the call.
        handler = AsyncMock()
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "from A", "userId": "7", "requestId": "req-A"}, "sid-1"
        )
        await server.handle_process_chat_input(
            {"message": "from B", "userId": "8", "requestId": "req-B"}, "sid-1"
        )

        assert handler.await_args_list[0].args[4] == "req-A"
        assert handler.await_args_list[1].args[4] == "req-B"

    async def test_handler_failure_echoes_request_id_on_the_error(self, server):
        handler = AsyncMock(side_effect=Exception("agent exploded"))
        server.set_nous_handler(handler)

        await server.handle_process_chat_input(
            {"message": "hi", "userId": "7", "requestId": "req-abc"}, "sid-1"
        )

        event, envelope, _ = emitted(server)
        assert event == "nous.chat/error"
        assert envelope["data"]["requestId"] == "req-abc"
