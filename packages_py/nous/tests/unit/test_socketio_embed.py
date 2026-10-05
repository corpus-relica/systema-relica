"""The socket side of `nous.ai/embed` (#962).

Archivist asks over the same kind of socket Portal uses and reads the ack.
Two things are load-bearing: a failure comes back as DATA (`ok: false` with a
code), because a `success: false` ack reaches the caller as a bare message;
and NOUS accepts messages over engineio's 1 MB default, which closes the
socket instead of refusing the request.
"""

import asyncio

import pytest

from src.server import socketio_server
from src.server.socketio_server import (
    EMBED,
    EMBED_MAX_TEXTS_PER_REQUEST,
    MAX_HTTP_BUFFER_SIZE,
    NOUSSocketIOServer,
)
from src.services.embedder import EmbedError


class StubEmbedder:
    model_id = "openai/text-embedding-3-large@2"
    dimensions = 2

    def __init__(self, truncated=None, error=None, delay=0):
        self.truncated = truncated or []
        self.error = error
        self.delay = delay
        self.calls = []

    async def embed(self, texts, input_type):
        self.calls.append((list(texts), input_type))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error:
            raise self.error
        return [[0.6, 0.8] for _ in texts], self.truncated


def server_with(embedder=None, factory=None):
    srv = NOUSSocketIOServer()
    srv._embedder_factory = factory or (lambda: embedder)
    return srv


def request(**payload):
    return {"id": "m1", "type": "request", "action": EMBED, "payload": payload}


def test_registers_the_contract_action():
    srv = NOUSSocketIOServer()
    assert srv.sio.handlers["/"][EMBED] == srv.handle_embed_direct


def test_accepts_messages_over_the_engineio_default():
    srv = NOUSSocketIOServer()
    assert srv.sio.eio.max_http_buffer_size == MAX_HTTP_BUFFER_SIZE > 1_000_000


@pytest.mark.asyncio
async def test_answers_vectors_with_the_model_id():
    stub = StubEmbedder(truncated=[1])
    answer = await server_with(stub).handle_embed_direct(
        "archivist", request(texts=["car", "automobile"], inputType="query")
    )
    assert answer == {
        "ok": True,
        "vectors": [[0.6, 0.8], [0.6, 0.8]],
        "model": "openai/text-embedding-3-large@2",
        "dimensions": 2,
        "truncated": [1],
    }
    assert stub.calls == [(["car", "automobile"], "query")]


@pytest.mark.asyncio
async def test_input_type_defaults_to_document():
    stub = StubEmbedder()
    await server_with(stub).handle_embed_direct("archivist", request(texts=["car"]))
    assert stub.calls[0][1] == "document"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"texts": []},
        {"texts": "car"},
        {"texts": ["car"], "inputType": "passage"},
        {"texts": [f"t{i}" for i in range(EMBED_MAX_TEXTS_PER_REQUEST + 1)]},
    ],
)
async def test_refuses_a_bad_request_as_invalid_without_calling_the_provider(payload):
    stub = StubEmbedder()
    answer = await server_with(stub).handle_embed_direct("archivist", request(**payload))
    assert answer["ok"] is False and answer["code"] == "invalid"
    assert stub.calls == []


@pytest.mark.asyncio
async def test_a_missing_key_is_not_configured_and_retried_on_the_next_call():
    builds = []

    def factory():
        builds.append(1)
        raise EmbedError("not_configured", "OPENAI_API_KEY is not set for NOUS")

    srv = server_with(factory=factory)
    first = await srv.handle_embed_direct("archivist", request(texts=["car"]))
    await srv.handle_embed_direct("archivist", request(texts=["car"]))
    assert first == {
        "ok": False,
        "code": "not_configured",
        "message": "OPENAI_API_KEY is not set for NOUS",
    }
    assert len(builds) == 2


@pytest.mark.asyncio
async def test_a_provider_failure_is_a_provider_error():
    stub = StubEmbedder(error=EmbedError("provider_error", "RateLimitError: slow down"))
    answer = await server_with(stub).handle_embed_direct("archivist", request(texts=["car"]))
    assert answer["code"] == "provider_error"


@pytest.mark.asyncio
async def test_a_slow_provider_is_cut_off_before_the_callers_timeout(monkeypatch):
    monkeypatch.setattr(socketio_server.config, "EMBED_DEADLINE_SECONDS", 0.01)
    stub = StubEmbedder(delay=1)
    answer = await server_with(stub).handle_embed_direct("archivist", request(texts=["car"]))
    assert answer["ok"] is False and answer["code"] == "provider_error"


@pytest.mark.asyncio
async def test_never_answers_with_success_false():
    stub = StubEmbedder(error=RuntimeError("boom"))
    answer = await server_with(stub).handle_embed_direct("archivist", request(texts=["car"]))
    assert "success" not in answer
    assert answer["code"] == "provider_error"
