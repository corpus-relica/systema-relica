"""The socket side of session proposals (#1170).

Portal asks with `nous.session/suggest` and waits thirty seconds for a
receipt; a suggestion run can take two minutes. So NOUS acknowledges at once
and answers later with `nous.session/suggestions`, echoing `requestId` — the
only thing Portal can route the answer by, since one socket carries every
user's requests (#987).
"""

import asyncio
from unittest.mock import AsyncMock

import pytest

from src.server.socketio_server import NOUSSocketIOServer

pytestmark = pytest.mark.asyncio

VIEW_MODEL = {"sessionId": "session-1", "currentStep": {"id": "what", "fields": []}}


@pytest.fixture
def server():
    srv = NOUSSocketIOServer()
    srv.sio.emit = AsyncMock()
    srv.connected_clients["portal"] = {"connected_at": 0, "environ": {}}
    return srv


def request(**overrides):
    payload = {
        "requestId": "req-1",
        "userId": "36",
        "sessionId": "session-1",
        "viewModel": VIEW_MODEL,
        "auth": {"jwt": "a.b.c"},
    }
    payload.update(overrides)
    return {"id": "m1", "type": "request", "action": "nous.session/suggest", "payload": payload}


async def settle(server):
    await asyncio.gather(*list(server._suggestion_tasks))


def emitted(server):
    args, kwargs = server.sio.emit.call_args
    return args[0], args[1], kwargs.get("room")


class TestSessionSuggest:
    async def test_it_is_registered_under_the_contract_action(self, server):
        assert "nous.session/suggest" in server.sio.handlers["/"]

    async def test_it_acknowledges_then_answers_with_the_request_id(self, server):
        suggestions = {"sessionId": "session-1", "stepId": "what", "proposals": [], "hints": [], "explanations": []}
        suggester = AsyncMock(return_value=suggestions)
        server.set_session_suggester(suggester)

        receipt = await server.handle_session_suggest_direct("portal", request())
        assert receipt["success"] is True

        await settle(server)
        event, envelope, room = emitted(server)

        assert event == "nous.session/suggestions"
        assert room == "portal"
        # Portal forwards `payload.data`, as for chat replies.
        assert envelope["data"] == {
            "requestId": "req-1",
            "sessionId": "session-1",
            "suggestions": suggestions,
        }
        suggester.assert_awaited_once_with(
            user_id="36", session_id="session-1", view_model=VIEW_MODEL, jwt="a.b.c"
        )

    async def test_a_failed_run_answers_with_an_error(self, server):
        server.set_session_suggester(AsyncMock(side_effect=RuntimeError("NOUS took too long")))

        receipt = await server.handle_session_suggest_direct("portal", request())
        await settle(server)
        event, envelope, _ = emitted(server)

        assert receipt["success"] is True
        assert event == "nous.session/suggestions"
        assert envelope["data"] == {
            "requestId": "req-1",
            "sessionId": "session-1",
            "error": "NOUS took too long",
        }

    @pytest.mark.parametrize(
        "overrides",
        [
            {"requestId": None},
            {"sessionId": ""},
            {"viewModel": None},
            {"auth": {}},
        ],
    )
    async def test_an_unanswerable_request_is_refused_in_the_receipt(self, server, overrides):
        suggester = AsyncMock()
        server.set_session_suggester(suggester)

        receipt = await server.handle_session_suggest_direct("portal", request(**overrides))

        assert receipt["success"] is False
        # Portal's client rejects the request with `error`.
        assert receipt["error"]
        assert not server._suggestion_tasks
        suggester.assert_not_awaited()
        server.sio.emit.assert_not_awaited()

    async def test_an_unknown_client_is_refused(self, server):
        server.set_session_suggester(AsyncMock())

        receipt = await server.handle_session_suggest_direct("stranger", request())

        assert receipt["success"] is False

    async def test_without_a_suggester_the_request_is_refused(self, server):
        receipt = await server.handle_session_suggest_direct("portal", request())

        assert receipt["success"] is False
