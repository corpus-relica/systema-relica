"""Model selection and the tracing gate (#989).

The load-bearing test here is `TestTracingGate`. Traces carry conversation
content and collection-scoped graph data to a third party, so tracing being
OFF has to be something the code asserts, not something that happens to be
true because an env file fails to load.
"""

import os
import pytest

from src.agent.model import (
    CACHE_TTL_ENV_VAR,
    DEFAULT_AGENT_MODEL,
    MODEL_ENV_VAR,
    TRACING_ENV_VAR,
    agent_model_name,
    cache_control,
    configure_tracing,
    model_provider,
    tracing_enabled,
)


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    """Neither flag inherited from the developer's own shell."""
    for var in (
        MODEL_ENV_VAR,
        TRACING_ENV_VAR,
        CACHE_TTL_ENV_VAR,
        "LANGCHAIN_TRACING_V2",
        "LANGSMITH_TRACING",
        "LANGCHAIN_API_KEY",
        "LANGSMITH_API_KEY",
    ):
        monkeypatch.delenv(var, raising=False)


class TestModelSelection:
    def test_defaults_to_claude(self):
        # Not merely a default: the previous value (claude-3-7-sonnet-latest)
        # was retired and 404'd on every call, so this pin is a live fix that
        # was deleted along with its file in #988.
        assert agent_model_name() == DEFAULT_AGENT_MODEL
        assert DEFAULT_AGENT_MODEL.startswith("anthropic:")

    def test_env_var_overrides(self, monkeypatch):
        monkeypatch.setenv(MODEL_ENV_VAR, "groq:moonshotai/kimi-k2-instruct")
        assert agent_model_name() == "groq:moonshotai/kimi-k2-instruct"

    def test_empty_override_falls_back(self, monkeypatch):
        # An env var set to nothing is a deployment slip, not a request for a
        # model named "".
        monkeypatch.setenv(MODEL_ENV_VAR, "")
        assert agent_model_name() == DEFAULT_AGENT_MODEL


class TestTracingGate:
    def test_off_by_default(self):
        assert not tracing_enabled()
        assert not configure_tracing()

    def test_off_is_written_explicitly(self):
        # The whole point. An inherited LANGCHAIN_TRACING_V2=true — from a
        # shell, a process manager, or a future .env fix — must not quietly
        # start shipping conversations off the machine.
        os.environ["LANGCHAIN_TRACING_V2"] = "true"
        os.environ["LANGSMITH_TRACING"] = "true"

        assert not configure_tracing()

        assert os.environ["LANGCHAIN_TRACING_V2"] == "false"
        assert os.environ["LANGSMITH_TRACING"] == "false"

    @pytest.mark.parametrize("value", ["1", "true", "TRUE", "yes", "on"])
    def test_opt_in_accepts_the_usual_spellings(self, monkeypatch, value):
        monkeypatch.setenv(TRACING_ENV_VAR, value)
        assert configure_tracing()
        assert os.environ["LANGCHAIN_TRACING_V2"] == "true"

    @pytest.mark.parametrize("value", ["0", "false", "no", "", "  "])
    def test_anything_else_is_off(self, monkeypatch, value):
        monkeypatch.setenv(TRACING_ENV_VAR, value)
        assert not configure_tracing()

    def test_opt_in_without_a_key_warns_rather_than_failing(
        self, monkeypatch, caplog
    ):
        # Missing key is a misconfiguration, not a reason to fail a user's turn.
        monkeypatch.setenv(TRACING_ENV_VAR, "true")
        assert configure_tracing()
        assert any("no LangSmith API key" in r.message for r in caplog.records)


class TestTemperature:
    """Found by running the golden questions against the real Anthropic API.

    `claude-sonnet-5` REJECTS a request carrying `temperature` — HTTP 400,
    "`temperature` is deprecated for this model" — so a low default, however
    sensible it sounds for tool-use discipline, made the default model
    completely unusable. Exactly the "the Anthropic path had never actually
    run" class of bug #987 warned this issue to expect.
    """

    def test_unset_by_default(self):
        from src.agent.model import agent_temperature

        assert agent_temperature() is None

    def test_opt_in_for_providers_that_accept_it(self, monkeypatch):
        from src.agent.model import TEMPERATURE_ENV_VAR, agent_temperature

        monkeypatch.setenv(TEMPERATURE_ENV_VAR, "0.6")
        assert agent_temperature() == 0.6

    def test_a_nonsense_value_leaves_it_unset(self, monkeypatch):
        # Better unset than crashing a turn on a typo in a deployment var.
        from src.agent.model import TEMPERATURE_ENV_VAR, agent_temperature

        monkeypatch.setenv(TEMPERATURE_ENV_VAR, "warm")
        assert agent_temperature() is None

    def test_build_model_sends_no_temperature_by_default(self, monkeypatch):
        import src.agent.model as model_module

        captured = {}

        def fake_init(name, **kwargs):
            captured.update(kwargs)
            return object()

        monkeypatch.setattr(model_module, "init_chat_model", fake_init)
        model_module.build_model()

        assert "temperature" not in captured


def built_kwargs(monkeypatch):
    """What `build_model` hands to `init_chat_model`."""
    import src.agent.model as model_module

    captured = {}

    def fake_init(name, **kwargs):
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(model_module, "init_chat_model", fake_init)
    model_module.build_model()
    return captured


class TestPromptCaching:
    """Every model call re-sends the tools, the system prompt and the whole
    conversation. Caching reprices what was sent before to about a tenth —
    and it is an Anthropic field, so it must never reach another provider."""

    def test_on_for_the_default_model(self):
        assert cache_control() == {"type": "ephemeral"}

    def test_a_one_hour_lifetime_is_opt_in(self, monkeypatch):
        monkeypatch.setenv(CACHE_TTL_ENV_VAR, "1h")
        assert cache_control() == {"type": "ephemeral", "ttl": "1h"}

    def test_a_nonsense_lifetime_falls_back_to_five_minutes(self, monkeypatch, caplog):
        monkeypatch.setenv(CACHE_TTL_ENV_VAR, "forever")
        assert cache_control() == {"type": "ephemeral"}
        assert any(CACHE_TTL_ENV_VAR in r.getMessage() for r in caplog.records)

    def test_off_for_other_providers(self, monkeypatch):
        monkeypatch.setenv(MODEL_ENV_VAR, "groq:moonshotai/kimi-k2-instruct")
        assert cache_control() is None

    def test_a_bare_claude_name_counts_as_anthropic(self):
        # `init_chat_model` infers the provider from a bare `claude-…` name.
        assert model_provider("claude-haiku-4-5") == "anthropic"
        assert model_provider("openai:gpt-5.4-mini") == "openai"

    def test_build_model_asks_for_automatic_caching(self, monkeypatch):
        kwargs = built_kwargs(monkeypatch)
        assert kwargs["model_kwargs"]["cache_control"] == {"type": "ephemeral"}

    def test_build_model_sends_no_marker_to_other_providers(self, monkeypatch):
        monkeypatch.setenv(MODEL_ENV_VAR, "groq:moonshotai/kimi-k2-instruct")
        kwargs = built_kwargs(monkeypatch)
        assert "cache_control" not in (kwargs.get("model_kwargs") or {})


def test_a_job_can_name_its_own_model(monkeypatch):
    # The document importer runs on NOUS_IMPORT_MODEL, not chat's (#1273).
    import src.agent.model as model_module

    names = []
    monkeypatch.setattr(model_module, "init_chat_model", lambda name, **kw: names.append(name) or object())
    monkeypatch.setenv("NOUS_AGENT_MODEL", "anthropic:claude-sonnet-5")
    model_module.build_model("anthropic:claude-opus-5-5")
    model_module.build_model()
    assert names == ["anthropic:claude-opus-5-5", "anthropic:claude-sonnet-5"]
