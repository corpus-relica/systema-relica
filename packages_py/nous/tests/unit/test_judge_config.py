"""The judge's defaults: #1310 measured jev-1.13.0 at 0.75 on the Gellish 2012 library; nothing is
measured on Gellish 2020 yet (#23, #49), so nothing is calibrated unless set by hand."""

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


def test_the_default_is_jev_at_0_75(load):
    c = load()
    assert (c.JUDGE_PROVIDER, c.JUDGE_MODEL, c.JUDGE_CUTOFF) == ("typesafe", "jev-1.13.0", 0.75)


@pytest.mark.parametrize("env", [
    {},
    {"JUDGE_MODEL": "jev-1.13.0", "JUDGE_CUTOFF": "0.75"},  # measured on 2012 only
    {"JUDGE_CUTOFF": "0.8"},
    {"JUDGE_PROVIDER": "openai"},
    {"JUDGE_MODEL": "jev-1.14.0"},
])
def test_nothing_is_calibrated_until_measured_on_gellish_2020(load, env):
    c = load(**env)
    assert c.CALIBRATED_JUDGES == set()
    assert c.JUDGE_CALIBRATED is False


def test_an_empty_setting_keeps_the_default(load):
    # ecosystem.config.js passes an unset variable as ''
    c = load(JUDGE_CALIBRATED="", JUDGE_CUTOFF="")
    assert c.JUDGE_CUTOFF == 0.75 and c.JUDGE_CALIBRATED is False


def test_an_explicit_setting_wins(load):
    assert load(JUDGE_CALIBRATED="false").JUDGE_CALIBRATED is False
    assert load(JUDGE_CUTOFF="0.8", JUDGE_CALIBRATED="true").JUDGE_CALIBRATED is True
