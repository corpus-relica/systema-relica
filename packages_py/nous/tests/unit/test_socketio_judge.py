"""The socket side of `nous.ai/judge` (#1309): answered in the ack, failures as data."""

import asyncio
import importlib

import pytest

from src.server import socketio_server
from src.server.socketio_server import JUDGE, NOUSSocketIOServer
from src.services.resolver.judge import Decision, JudgeError
from src.services.resolver.verdict import NEW


class StubJudge:
    model = "jev-stub"

    def __init__(self, delay=0):
        self.delay = delay

    async def choose(self, state, instructions, options):
        if self.delay:
            await asyncio.sleep(self.delay)
        return Decision("candidate 1", {"candidate 1": 0.9, NEW: 0.1}, 1.0)


CARD = {"uid": 7, "names": ["Neo"], "signals": {}}
ITEM = {"mention": {"mention": "Neo", "want": "individual"}, "candidates": [CARD], "retrieval": {"vectors": "used"}}


def request(**payload):
    return {"id": "m1", "type": "request", "action": JUDGE, "payload": payload}


def server_with(judge=None, factory=None):
    srv = NOUSSocketIOServer()
    srv._judge_factory = factory or (lambda: judge)
    return srv


@pytest.mark.asyncio
async def test_it_is_registered_on_the_judge_action():
    srv = NOUSSocketIOServer()
    assert JUDGE == "nous.ai/judge"
    assert srv.sio.handlers["/"][JUDGE] == srv.handle_judge_direct


@pytest.mark.asyncio
async def test_it_answers_judgements_with_the_model_and_cut_off(monkeypatch):
    monkeypatch.setattr(socketio_server.config, "JUDGE_CALIBRATED", False)
    out = await server_with(StubJudge()).handle_judge_direct("sid", request(items=[ITEM]))
    assert out["ok"] is True
    assert out["model"] == "jev-stub" and out["calibrated"] is False
    assert out["judgements"][0]["verdict"] == "matched" and out["judgements"][0]["uid"] == 7


@pytest.fixture
def default_config(monkeypatch):
    """The config as NOUS loads it with no JUDGE_CALIBRATED set."""
    monkeypatch.delenv("JUDGE_CALIBRATED", raising=False)
    importlib.reload(socketio_server.config)
    yield socketio_server.config
    monkeypatch.undo()
    importlib.reload(socketio_server.config)


@pytest.mark.asyncio
async def test_by_default_the_answer_is_not_calibrated(default_config):
    # Nothing is measured on Gellish 2020 yet (#23, #49).
    out = await server_with(StubJudge()).handle_judge_direct("sid", request(items=[ITEM]))
    assert out["ok"] is True and out["calibrated"] is False


@pytest.mark.asyncio
async def test_a_bad_request_is_invalid_data():
    srv = server_with(StubJudge())
    assert (await srv.handle_judge_direct("sid", request(items=[])))["code"] == "invalid"
    assert (await srv.handle_judge_direct("sid", request(items=[{}])))["code"] == "invalid"
    assert (await srv.handle_judge_direct("sid", request(items=[ITEM] * 26)))["code"] == "invalid"


@pytest.mark.asyncio
async def test_no_key_is_not_configured_and_is_retried_next_time():
    calls = []

    def factory():
        calls.append(1)
        raise JudgeError("not_configured", "TYPESAFE_API_KEY is not set for NOUS")

    srv = server_with(factory=factory)
    out = await srv.handle_judge_direct("sid", request(items=[ITEM]))
    assert out == {"ok": False, "code": "not_configured", "message": "TYPESAFE_API_KEY is not set for NOUS"}
    await srv.handle_judge_direct("sid", request(items=[ITEM]))
    assert len(calls) == 2


@pytest.mark.asyncio
async def test_a_slow_judge_is_a_provider_error(monkeypatch):
    monkeypatch.setattr(socketio_server.config, "JUDGE_DEADLINE_SECONDS", 0.01)
    out = await server_with(StubJudge(delay=1)).handle_judge_direct("sid", request(items=[ITEM]))
    assert out["ok"] is False and out["code"] == "provider_error"
