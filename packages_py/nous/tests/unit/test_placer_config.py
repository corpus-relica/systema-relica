"""The placer's defaults (#1427): calibrated only for the setting measured on held-out cases
(place-eval set 4's hold-out, ctx `place-eval/runs/holdout-set4.md`)."""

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


def test_the_measured_setting_is_calibrated(load):
    c = load()
    assert c.CALIBRATED_PLACEMENTS == {("jev-1.13.0", 0.9)}
    assert c.PLACEMENT_CALIBRATED is True


@pytest.mark.parametrize("env", [
    {"PLACEMENT_CUTOFF": "0.8"},
    {"PLACEMENT_MODEL": "jev-1.14.0"},
])
def test_anything_else_is_not_calibrated(load, env):
    assert load(**env).PLACEMENT_CALIBRATED is False


def test_an_explicit_setting_wins(load):
    assert load(PLACEMENT_CALIBRATED="false").PLACEMENT_CALIBRATED is False


def test_an_empty_setting_keeps_the_default(load):
    # ecosystem.config.js passes an unset variable as ''
    c = load(PLACEMENT_CUTOFF="", PLACEMENT_CALIBRATED="")
    assert c.PLACEMENT_CUTOFF == 0.9 and c.PLACEMENT_CALIBRATED is True


def test_the_time_limits_nest(load):
    c = load()
    assert c.PLACEMENT_REQUEST_TIMEOUT_SECONDS < c.PLACEMENT_CONCEPT_SECONDS < c.PLACEMENT_DEADLINE_SECONDS < 24
