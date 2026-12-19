"""NOUS listens on loopback unless NOUS_BIND_HOST or BIND_HOST names another address (#95)."""
import importlib
import os

import dotenv
import pytest

from src import config


def test_nous_binds_loopback_when_nothing_is_set():
    assert config.bind_host({}) == "127.0.0.1"
    assert config.bind_host({"NOUS_BIND_HOST": "", "BIND_HOST": ""}) == "127.0.0.1"


def test_nous_bind_host_setting_is_honoured():
    assert config.bind_host({"BIND_HOST": "10.0.0.5"}) == "10.0.0.5"
    assert config.bind_host({"NOUS_BIND_HOST": "0.0.0.0", "BIND_HOST": "10.0.0.5"}) == "0.0.0.0"
    assert config.bind_host({"NOUS_BIND_HOST": "", "BIND_HOST": "10.0.0.5"}) == "10.0.0.5"


def test_the_nous_listen_host_comes_from_bind_host():
    try:
        with pytest.MonkeyPatch.context() as mp:
            mp.delenv("NOUS_BIND_HOST", raising=False)
            mp.delenv("BIND_HOST", raising=False)
            mp.setattr(dotenv, "load_dotenv", lambda *args, **kwargs: False)
            reloaded = importlib.reload(config)
            assert reloaded.NOUS_HOST == reloaded.bind_host(os.environ)
            assert reloaded.NOUS_HOST == "127.0.0.1"
    finally:
        importlib.reload(config)
