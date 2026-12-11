"""The placer's defaults: #1427 measured jev-1.13.0 at 0.9 on place-eval set 4's hold-out, on the
Gellish 2012 library; nothing is measured on Gellish 2020 yet (#23, #49), so nothing is calibrated
unless set by hand."""

import importlib

import pytest

from src import config

KEYS = ("PLACEMENT_PROVIDER", "PLACEMENT_MODEL", "PLACEMENT_CUTOFF", "PLACEMENT_CALIBRATED")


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


def test_the_default_is_the_chosen_setting(load):
    c = load()
    assert (c.PLACEMENT_PROVIDER, c.PLACEMENT_MODEL, c.PLACEMENT_CUTOFF) == ("typesafe", "jev-1.13.0", 0.9)


@pytest.mark.parametrize("env", [
    {},
    {"PLACEMENT_MODEL": "jev-1.13.0", "PLACEMENT_CUTOFF": "0.9"},  # measured on 2012 only
    {"PLACEMENT_CUTOFF": "0.8"},
    {"PLACEMENT_MODEL": "jev-1.14.0"},
])
def test_nothing_is_calibrated_until_measured_on_gellish_2020(load, env):
    c = load(**env)
    assert c.CALIBRATED_PLACEMENTS == set()
    assert c.PLACEMENT_CALIBRATED is False


def test_an_explicit_setting_wins(load):
    assert load(PLACEMENT_CALIBRATED="false").PLACEMENT_CALIBRATED is False
    assert load(PLACEMENT_CALIBRATED="true").PLACEMENT_CALIBRATED is True


def test_an_empty_setting_keeps_the_default(load):
    # ecosystem.config.js passes an unset variable as ''
    c = load(PLACEMENT_CUTOFF="", PLACEMENT_CALIBRATED="")
    assert c.PLACEMENT_CUTOFF == 0.9 and c.PLACEMENT_CALIBRATED is False


def test_the_time_limits_nest(load):
    c = load()
    assert c.PLACEMENT_REQUEST_TIMEOUT_SECONDS < c.PLACEMENT_CONCEPT_SECONDS < c.PLACEMENT_DEADLINE_SECONDS < 24
