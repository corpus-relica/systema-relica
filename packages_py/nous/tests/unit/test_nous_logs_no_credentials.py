"""NOUS writes no request's credential or chat text to its output (#130).

Every request Portal forwards carries the asking user's access token
(`payload.auth.jwt`); chat requests also carry what the person typed. Under
PM2 or Docker, whatever NOUS prints or logs is kept, so a token there can be
replayed by anyone who reads the logs. These tests drive the real handlers with
logging at DEBUG and read stdout, stderr and every log record.
"""

import logging
import re
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.server.socketio_server import SESSION_SUGGEST, NOUSSocketIOServer
from src.services.definition_generator import DefinitionGenerator

TOKEN = "eyJhbGciOiJIUzI1NiJ9.SECRETPAYLOAD130.c2lnbmF0dXJl"
MESSAGE = "my landlord's name is Quentin Marlowe and he owes me money"
KIND_NAME = "quentinesque gadget"
SUPERTYPE_UID = "777130"
NEW_SUPERTYPE = "marlowe apparatus"
VIEW_MODEL_TEXT = "a draft only its owner should see"
PROMPT = "write me a poem about Quentin Marlowe"

ALLOWED = re.compile(r"[\w./-]+ user=\S+ request=\S+( session=\S+)?( \w+=\d+)*")


@pytest.fixture
def server():
    srv = NOUSSocketIOServer()
    srv.sio.emit = AsyncMock()
    srv.connected_clients["sid-1"] = {"connected_at": 0, "environ": {}}
    return srv


def chat_payload():
    return {
        "message": MESSAGE,
        "userId": "7",
        "requestId": "req-1",
        "context": {"environmentId": "env-1"},
        "auth": {"jwt": TOKEN},
    }


def definition_payload():
    return {
        "supertypeUID": SUPERTYPE_UID,
        "newKindName": KIND_NAME,
        "newSupertype": {"name": NEW_SUPERTYPE, "definition": "that rattles"},
        "auth": {"jwt": TOKEN},
    }


def suggest_payload():
    return {
        "requestId": "req-s",
        "userId": "36",
        "sessionId": "session-1",
        "viewModel": {"sessionId": "session-1", "draft": VIEW_MODEL_TEXT},
        "auth": {"jwt": TOKEN},
    }


def real_generator(fails=False):
    generator = DefinitionGenerator(rest=MagicMock())
    generator.tools = MagicMock()
    generator.openai_client = MagicMock()
    if fails:
        generator.tools.invoke = AsyncMock(
            side_effect=RuntimeError(f"GET /specialization?uid={SUPERTYPE_UID} {TOKEN}")
        )
        generator.openai_client.chat.completions.create = AsyncMock(
            side_effect=RuntimeError(f"cannot define {KIND_NAME} under {NEW_SUPERTYPE}")
        )
        return generator
    generator.tools.invoke = AsyncMock(
        return_value={
            "facts": [
                {"lh_object_name": "apparatus", "rh_object_name": "artefact", "partial_definition": "that works"}
            ]
        }
    )
    answer = SimpleNamespace(message=SimpleNamespace(content="that is a gadget that hums"))
    generator.openai_client.chat.completions.create = AsyncMock(
        return_value=SimpleNamespace(choices=[answer])
    )
    return generator


def written(caplog, capsys):
    streams = capsys.readouterr()
    return caplog.text + streams.out + streams.err


def start(caplog, capsys):
    caplog.set_level(logging.DEBUG)
    capsys.readouterr()
    caplog.clear()


async def settle(srv):
    for task in list(srv._suggestion_tasks):
        await task


def explode(*args, **kwargs):
    raise RuntimeError(f"boom {TOKEN} {MESSAGE} {VIEW_MODEL_TEXT}")


@pytest.mark.asyncio
async def test_chat_input_writes_no_token_at_any_level(server, caplog, capsys):
    start(caplog, capsys)
    server.set_nous_handler(AsyncMock())

    await server.handle_process_chat_input_direct("sid-1", {"payload": chat_payload()})

    assert TOKEN not in written(caplog, capsys)


@pytest.mark.asyncio
async def test_definition_request_writes_no_token_at_any_level(server, caplog, capsys):
    cases = {
        "answers": (False, "that is a gadget that hums"),
        "fails": (True, ""),
    }
    for name, (fails, expected) in cases.items():
        generator = real_generator(fails)
        server.set_definition_generator(generator.generate_definition)
        start(caplog, capsys)

        answer = await server.handle_conjure_definition_direct(
            "sid-1", {"payload": definition_payload()}
        )

        assert answer["definition"] == expected, name
        assert generator.openai_client.chat.completions.create.await_count == 1, name
        out = written(caplog, capsys)
        assert TOKEN not in out, name
        for payload_text in (KIND_NAME, SUPERTYPE_UID, NEW_SUPERTYPE):
            assert payload_text not in out, name


@pytest.mark.asyncio
async def test_generate_response_and_enveloped_message_write_no_token(
    server, caplog, capsys
):
    start(caplog, capsys)
    server.set_nous_handler(AsyncMock())
    server.register_handler("process-chat-input", server.handle_process_chat_input)
    caplog.clear()

    await server.handle_generate_response_direct(
        "sid-1", {"payload": {"prompt": PROMPT, "auth": {"jwt": TOKEN}}}
    )
    await server.handle_message(
        "sid-1", {"id": "m1", "type": "process-chat-input", "payload": chat_payload()}
    )

    out = written(caplog, capsys)
    assert TOKEN not in out
    assert PROMPT not in out


@pytest.mark.asyncio
async def test_a_failing_handler_is_logged_by_exception_class_only(
    server, caplog, capsys
):
    server.set_nous_handler(AsyncMock(side_effect=explode))
    server.set_definition_generator(AsyncMock(side_effect=explode))
    server.register_handler("process-chat-input", AsyncMock(side_effect=explode))

    cases = {
        "chat": lambda: server.handle_process_chat_input_direct(
            "sid-1", {"payload": chat_payload()}
        ),
        "definition": lambda: server.handle_conjure_definition_direct(
            "sid-1", {"payload": definition_payload()}
        ),
        "envelope": lambda: server.handle_message(
            "sid-1", {"id": "m1", "type": "process-chat-input", "payload": chat_payload()}
        ),
    }
    for name, call in cases.items():
        start(caplog, capsys)
        await call()
        out = written(caplog, capsys)
        assert TOKEN not in out, name
        assert MESSAGE not in out, name
        assert "RuntimeError" in out, name
        assert "in explode" in out, name


@pytest.mark.asyncio
async def test_session_suggest_logs_no_token_or_error_text(server, caplog, capsys):
    suggesters = {
        "success": AsyncMock(return_value={"proposals": []}),
        "failure": AsyncMock(side_effect=explode),
    }
    for name, suggester in suggesters.items():
        server.set_session_suggester(suggester)
        start(caplog, capsys)

        receipt = await server.handle_session_suggest_direct(
            "sid-1", {"payload": suggest_payload()}
        )
        await settle(server)

        assert receipt["success"] is True, name
        out = written(caplog, capsys)
        assert TOKEN not in out, name
        assert VIEW_MODEL_TEXT not in out, name
    assert "RuntimeError" in out
    assert "in explode" in out


@pytest.mark.asyncio
async def test_chat_text_stays_out_of_info_logs(server, caplog, capsys):
    server.register_handler("process-chat-input", server.handle_process_chat_input)
    cases = {
        "with the agent": True,
        "without the agent": False,
    }
    for name, with_agent in cases.items():
        if with_agent:
            server.set_nous_handler(AsyncMock())
        elif hasattr(server, "_nous_user_input_handler"):
            del server._nous_user_input_handler
        start(caplog, capsys)

        await server.handle_process_chat_input_direct("sid-1", {"payload": chat_payload()})
        await server.handle_message(
            "sid-1", {"id": "m1", "type": "process-chat-input", "payload": chat_payload()}
        )

        loud = [r.getMessage() for r in caplog.records if r.levelno >= logging.INFO]
        assert not any(MESSAGE in line for line in loud), name
        assert MESSAGE not in "".join(capsys.readouterr()), name


@pytest.mark.asyncio
async def test_main_input_handler_logs_no_chat_text(monkeypatch, caplog, capsys):
    import main

    monkeypatch.setattr(main, "NOUS_SEARCH_LOG", "")
    handlers = {}
    socket = MagicMock()
    socket.set_nous_handler = lambda h: handlers.__setitem__("input", h)
    socket.set_session_suggester = lambda h: handlers.__setitem__("suggest", h)
    socket.send_error_message = AsyncMock()
    monkeypatch.setattr(main, "nous_socketio_server", socket)
    monkeypatch.setattr(main.portal_sessions, "session_for", AsyncMock(side_effect=explode))
    failing = MagicMock()
    failing.suggest = AsyncMock(side_effect=explode)
    monkeypatch.setattr(main, "_session_suggester", failing)
    await main.main()

    start(caplog, capsys)
    await handlers["input"]("7", "env-1", MESSAGE, "client-1", "req-1", TOKEN)
    with pytest.raises(main.SuggestionError):
        await handlers["suggest"]("36", "session-1", {"draft": VIEW_MODEL_TEXT}, TOKEN)

    out = written(caplog, capsys)
    assert MESSAGE not in out
    assert TOKEN not in out
    assert VIEW_MODEL_TEXT not in out
    assert "RuntimeError" in out
    assert "in explode" in out
    socket.send_error_message.assert_awaited_once()


@pytest.mark.asyncio
async def test_a_request_is_logged_by_type_user_and_request_id(server, caplog, capsys):
    server.set_nous_handler(AsyncMock())
    server.set_definition_generator(real_generator().generate_definition)
    server.set_session_suggester(AsyncMock(return_value={"proposals": []}))
    server.register_handler("process-chat-input", server.handle_process_chat_input)

    async def suggest():
        await server.handle_session_suggest_direct("sid-1", {"payload": suggest_payload()})
        await settle(server)

    cases = [
        ("process-chat-input user=7 request=req-1", lambda: server.handle_process_chat_input_direct(
            "sid-1", {"payload": chat_payload()}
        )),
        ("conjure-definition user=- request=-", lambda: server.handle_conjure_definition_direct(
            "sid-1", {"payload": definition_payload()}
        )),
        (f"{SESSION_SUGGEST} user=36 request=req-s session=session-1", suggest),
        ("process-chat-input user=7 request=req-1", lambda: server.handle_message(
            "sid-1", {"id": "m1", "type": "process-chat-input", "payload": chat_payload()}
        )),
    ]
    for label, call in cases:
        start(caplog, capsys)
        await call()

        lines = [r.getMessage() for r in caplog.records]
        assert any(line.startswith(label) for line in lines), label
        strays = [line for line in lines if not ALLOWED.fullmatch(line)]
        assert strays == [], label
