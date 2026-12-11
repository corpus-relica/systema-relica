"""The socket side of `nous.ai/place` (#1427): answered in the ack, failures as data."""

import importlib
import json
import os

import pytest

from src.server import socketio_server
from src.server.socketio_server import PLACE, NOUSSocketIOServer
from src.services.resolver.judge import JudgeError
from tests.unit.test_placer import SPINE, TruthJudge, taxonomy

CONCEPT = {"term": "flashlight", "definition": "a small portable electric lamp", "found": ["103"],
           "retrieval": {"vectors": "used"}}


def request(**payload):
    return {"id": "m1", "type": "request", "action": PLACE, "payload": payload}


def server_with(factory):
    srv = NOUSSocketIOServer()
    srv._placer_factory = factory
    return srv


def truth_factory():
    truth = TruthJudge(taxonomy(), "lamp")

    def factory(deadline):
        return truth

    factory.model = "jev-stub"
    return factory


@pytest.mark.asyncio
async def test_it_is_registered_on_the_place_action():
    srv = NOUSSocketIOServer()
    assert PLACE == "nous.ai/place"
    assert srv.sio.handlers["/"][PLACE] == srv.handle_place_direct


@pytest.mark.asyncio
async def test_it_answers_placements_with_the_model_and_cut_off(monkeypatch):
    monkeypatch.setattr(socketio_server.config, "PLACEMENT_CALIBRATED", False)
    out = await server_with(truth_factory).handle_place_direct("sid", request(concepts=[CONCEPT], spine=SPINE))
    assert out["ok"] is True
    assert out["model"] == "jev-stub" and out["cutoff"] == 0.9 and out["calibrated"] is False
    assert out["placements"][0]["status"] == "confident"
    assert out["placements"][0]["candidates"][0]["uid"] == "103"
    json.dumps(out)  # the ack is plain JSON


@pytest.fixture
def default_config(monkeypatch):
    """The config as NOUS loads it with no PLACEMENT_CALIBRATED set."""
    monkeypatch.delenv("PLACEMENT_CALIBRATED", raising=False)
    importlib.reload(socketio_server.config)
    yield socketio_server.config
    monkeypatch.undo()
    importlib.reload(socketio_server.config)


@pytest.mark.asyncio
async def test_by_default_the_answer_is_not_calibrated(default_config):
    # Nothing is measured on Gellish 2020 yet (#23, #49).
    out = await server_with(truth_factory).handle_place_direct("sid", request(concepts=[CONCEPT], spine=SPINE))
    assert out["ok"] is True and out["calibrated"] is False


@pytest.mark.asyncio
async def test_a_bad_request_is_invalid_data():
    srv = server_with(truth_factory)
    assert (await srv.handle_place_direct("sid", request(concepts=[], spine=SPINE)))["code"] == "invalid"
    assert (await srv.handle_place_direct("sid", request(concepts=[CONCEPT] * 11, spine=SPINE)))["code"] == "invalid"
    assert (await srv.handle_place_direct("sid", request(concepts=[CONCEPT])))["code"] == "invalid"
    assert (await srv.handle_place_direct("sid", request(concepts=[CONCEPT], spine=[[1, "x"]])))["code"] == "invalid"
    assert (await srv.handle_place_direct("sid", request(concepts=[{"term": "x"}], spine=SPINE)))["code"] == "invalid"
    many = dict(CONCEPT, found=list(range(41)))
    assert (await srv.handle_place_direct("sid", request(concepts=[many], spine=SPINE)))["code"] == "invalid"


@pytest.mark.asyncio
async def test_no_key_is_not_configured_and_is_tried_again_next_time():
    builds = []

    def factory():
        builds.append(1)
        raise JudgeError("not_configured", "TYPESAFE_API_KEY is not set for NOUS")

    srv = server_with(factory)
    out = await srv.handle_place_direct("sid", request(concepts=[CONCEPT], spine=SPINE))
    assert out == {"ok": False, "code": "not_configured", "message": "TYPESAFE_API_KEY is not set for NOUS"}
    await srv.handle_place_direct("sid", request(concepts=[CONCEPT], spine=SPINE))
    assert len(builds) == 2
