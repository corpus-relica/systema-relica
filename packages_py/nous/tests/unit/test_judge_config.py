"""The judge's defaults (#1310): calibrated only for the model and cut-off measured on held-out cases."""

import importlib

import pytest

from src import config

KEYS = ("JUDGE_PROVIDER", "JUDGE_MODEL", "JUDGE_CUTOFF", "JUDGE_CALIBRATED")


@pytest.fixture
def load(monkeypatch):
    def _load(**env):
        for k in KEYS:
            monkeypatch.delenv(k, raising=False)
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        return importlib.reload(config)

    yield _load
    for k in KEYS:
        monkeypatch.delenv(k, raising=False)
    importlib.reload(config)


def test_jev_at_its_measured_cut_off_is_calibrated(load):
    c = load()
    assert (c.JUDGE_PROVIDER, c.JUDGE_MODEL, c.JUDGE_CUTOFF) == ("typesafe", "jev-1.13.0", 0.75)
    assert c.JUDGE_CALIBRATED is True


def test_an_empty_setting_keeps_the_default(load):
    # ecosystem.config.js passes an unset variable as ''
    assert load(JUDGE_CALIBRATED="", JUDGE_CUTOFF="").JUDGE_CALIBRATED is True


@pytest.mark.parametrize("env", [
    {"JUDGE_CUTOFF": "0.8"},
    {"JUDGE_PROVIDER": "openai"},
    {"JUDGE_MODEL": "jev-1.14.0"},
])
def test_anything_else_is_not_calibrated(load, env):
    assert load(**env).JUDGE_CALIBRATED is False


def test_an_explicit_setting_wins(load):
    assert load(JUDGE_CALIBRATED="false").JUDGE_CALIBRATED is False
    assert load(JUDGE_CUTOFF="0.8", JUDGE_CALIBRATED="true").JUDGE_CALIBRATED is True
