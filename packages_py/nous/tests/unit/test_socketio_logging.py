"""NOUS's Socket.IO server logs no packet payloads (#53).

At INFO, python-socketio and engineio log every packet with its whole payload,
and an embed reply is megabytes of numbers on one line. Their loggers stay at
WARNING; NOUS's own lines are unchanged.
"""

import asyncio
import contextlib
import logging

import pytest
import socketio
from aiohttp import web

from src.server import socketio_server
from src.server.socketio_server import EMBED, NOUSSocketIOServer

SENTINEL = 0.123456


class StubEmbedder:
    model_id = "stub@3"
    dimensions = 3

    async def embed(self, texts, input_type):
        return [[SENTINEL, SENTINEL, SENTINEL] for _ in texts], []


class Capture(logging.Handler):
    def __init__(self):
        super().__init__(level=logging.DEBUG)
        self.records = []

    def emit(self, record):
        self.records.append(record)

    def messages(self, name=None):
        return [
            r.getMessage() for r in self.records if name is None or r.name == name
        ]


@contextlib.contextmanager
def captured_at_info():
    root = logging.getLogger()
    level = root.level
    handler = Capture()
    root.setLevel(logging.INFO)
    root.addHandler(handler)
    try:
        yield handler
    finally:
        root.removeHandler(handler)
        root.setLevel(level)


@contextlib.asynccontextmanager
async def served(srv):
    app = web.Application()
    srv.sio.attach(app)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    client = socketio.AsyncClient()
    try:
        await client.connect(f"http://127.0.0.1:{port}", transports=["websocket"])
        yield client
    finally:
        if client.connected:
            await client.disconnect()
        await runner.cleanup()


async def until(condition, seconds=5.0):
    deadline = asyncio.get_event_loop().time() + seconds
    while not condition():
        if asyncio.get_event_loop().time() > deadline:
            raise AssertionError("timed out waiting")
        await asyncio.sleep(0.01)


def test_socketio_loggers_are_not_at_info():
    with captured_at_info():
        srv = NOUSSocketIOServer()
        assert srv.sio.logger is not socketio_server.logger
        assert srv.sio.logger.getEffectiveLevel() >= logging.WARNING
        assert srv.sio.eio.logger.getEffectiveLevel() >= logging.WARNING


@pytest.mark.asyncio
async def test_an_embed_reply_is_not_logged():
    with captured_at_info() as capture:
        srv = NOUSSocketIOServer()
        srv._embedder_factory = StubEmbedder
        async with served(srv) as client:
            answer = await client.call(
                EMBED,
                {"id": "m1", "type": "request", "action": EMBED,
                 "payload": {"texts": ["car", "automobile"], "inputType": "query"}},
                timeout=5,
            )
        assert answer["vectors"][0][0] == SENTINEL
        logged = capture.messages()
        assert logged
        assert not [m for m in logged if '"vectors"' in m or str(SENTINEL) in m]


@pytest.mark.asyncio
async def test_nous_own_lines_are_still_logged():
    with captured_at_info() as capture:
        srv = NOUSSocketIOServer()

        async def handler(payload, sid):
            return {}

        srv.register_handler("x", handler)
        async with served(srv):
            await until(lambda: srv.connected_clients)
        await until(lambda: not srv.connected_clients)
        await srv.handle_disconnect("unknown")

        own = [
            (r.levelno, r.getMessage())
            for r in capture.records
            if r.name == socketio_server.logger.name
        ]
        expected = [
            (logging.INFO, "Registered handler for message type"),
            (logging.INFO, "Client connected"),
            (logging.INFO, "Client disconnected"),
            (logging.WARNING, "Disconnect event for unknown client"),
        ]
        for level, start in expected:
            assert any(l == level and m.startswith(start) for l, m in own), start
