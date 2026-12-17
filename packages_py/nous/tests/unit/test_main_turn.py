"""A whole turn through main.py's handler (#989).

Everything below the socket is real — session, tracker, grounding, prompt
assembly, agent loop, progress emitter — with only the model scripted and the
network doubled. What is under test is the WIRING: that the credential reaches
the tools, that the environment header reaches the prompt, that progress
reaches the socket with a correlation id, and that a failure still answers.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock

from langchain_core.messages import AIMessage, ToolMessage

pytestmark = pytest.mark.asyncio


@pytest.fixture
def wired(monkeypatch):
    """main.py with its network doubled and its model scripted."""
    import main
    import src.agent.agent as agent_module
    from src.agent.grounding import GroundingResolver

    # Fresh per-test state: these are process-wide by design, and leaking a
    # cached grounding or tracker between tests would hide real coupling.
    main.environments.clear()
    main.turn_contexts.clear()
    main._agent = None
    monkeypatch.setattr(main, "grounding_resolver", GroundingResolver())
    # The root .env.local names dev's real search log (#1204): a test turn's
    # searches must never land in it.
    monkeypatch.setattr(main, "NOUS_SEARCH_LOG", "")

    scope = MagicMock()
    scope.user_id = "7"
    scope.visible_collections = list(range(36))
    scope.environment_id = "env-1"

    session = MagicMock()
    session.scope = scope
    session.on = MagicMock()

    monkeypatch.setattr(
        main.portal_sessions, "session_for", AsyncMock(return_value=session)
    )

    # Grounding + reconcile both read through this.
    rest_get = AsyncMock(
        return_value={
            "id": "env-1",
            "facts": [],
            "selectedEntityId": 730044,
        }
    )
    monkeypatch.setattr(main.portal_rest, "get", rest_get)
    monkeypatch.setattr(main.portal_rest, "post", AsyncMock(return_value={}))

    server = MagicMock()
    server.send_final_answer = AsyncMock()
    server.send_error_message = AsyncMock()
    server.send_progress_event = AsyncMock()
    monkeypatch.setattr(main, "nous_socketio_server", server)

    captured = {}

    def fake_create(
        model, tools, prompt=None, checkpointer=None, interrupt_before=None, pre_model_hook=None
    ):
        captured["prompt"] = prompt
        captured.setdefault("prompts", []).append(prompt)
        captured["tools"] = tools

        async def astream(payload, config, stream_mode=None):
            captured["config"] = config
            captured["payload"] = payload
            yield {
                "agent": {
                    "messages": [
                        AIMessage(
                            content="",
                            tool_calls=[
                                {
                                    "name": "search_text",
                                    "args": {"searchTerm": "car"},
                                    "id": "c1",
                                }
                            ],
                        )
                    ]
                }
            }
            yield {
                "tools": {
                    "messages": [
                        ToolMessage(
                            content='{"facts": [], "totalCount": 47}',
                            tool_call_id="c1",
                            name="search_text",
                        )
                    ]
                }
            }
            # Anthropic's real shape: a list of content blocks, not a string.
            yield {
                "agent": {
                    "messages": [
                        AIMessage(
                            content=[
                                {"type": "text", "text": "A car is "},
                                {"type": "text", "text": "a physical object."},
                            ]
                        )
                    ]
                }
            }

        graph = MagicMock()
        graph.astream = astream
        return graph

    monkeypatch.setattr(agent_module, "create_react_agent", fake_create)
    monkeypatch.setattr(
        agent_module, "build_model", lambda *a, **kw: MagicMock()
    )

    return main, server, captured


def system_text(prompt):
    """The system prompt's text, whether or not it carries a cache marker."""
    if isinstance(prompt, str):
        return prompt
    return "".join(block["text"] for block in prompt.content)


async def run_turn(main, message="what is this?", jwt="jwt-abc", request_id="req-1"):
    handler = {}

    async def capture(h):
        handler["h"] = h

    # main() registers the handler on the socket server; grab it from there
    # rather than re-implementing it.
    main.nous_socketio_server.set_nous_handler = lambda h: handler.__setitem__("h", h)
    await main.main()
    return await handler["h"]("7", "env-1", message, "client-1", request_id, jwt)


class TestASuccessfulTurn:
    async def test_it_answers_with_the_flattened_text(self, wired):
        main, server, _ = wired

        await run_turn(main)

        server.send_final_answer.assert_awaited_once()
        client_id, answer, request_id = server.send_final_answer.await_args.args
        # Flattened from Anthropic's block list, not stringified — the #987
        # bug that reached Viewfinder as "[object Object]".
        assert answer == "A car is a physical object."
        assert isinstance(answer, str)
        assert request_id == "req-1"

    async def test_progress_reaches_the_socket_in_order(self, wired):
        main, server, _ = wired

        await run_turn(main)

        events = [c.args[1] for c in server.send_progress_event.call_args_list]
        assert [e["kind"] for e in events] == ["tool_call", "tool_result"]
        assert [e["step"] for e in events] == [1, 2]
        # Every event carries the correlation id, or Portal cannot route it to
        # the one client that asked.
        assert all(e["requestId"] == "req-1" for e in events)
        # The result is summarized, never dumped.
        assert events[1]["summary"] == "47 results"

    async def test_the_environment_header_reaches_the_users_message(self, wired):
        main, _, captured = wired

        await run_turn(main)

        [message] = captured["payload"]["messages"]
        environment, question = message["content"]
        # The selection is what makes "what is this?" answerable at all, and it
        # was recovered from reconcile's camelCase key.
        assert "730044" in environment["text"]
        assert '"this" refers to' in environment["text"]
        assert "Collections you can see: 36" in environment["text"]
        assert question["text"] == "what is this?"

    async def test_the_system_prompt_carries_the_doctrine_and_no_environment(
        self, wired
    ):
        main, _, captured = wired

        await run_turn(main)

        text = system_text(captured["prompt"])
        assert "Never fabricate a UID" in text
        # Per-turn state in the cached prefix would invalidate everything
        # behind it on every turn.
        assert "Collections you can see" not in text
        assert "# Right now" not in text

    async def test_the_system_prompt_is_identical_on_every_turn(self, wired):
        main, _, captured = wired

        await run_turn(main, message="what is this?")
        await run_turn(main, message="and its parent?")

        first, second = captured["prompts"]
        assert system_text(first) == system_text(second)
        # While the message does change: the second turn carries a diff, not
        # the first turn's full contents.
        [message] = captured["payload"]["messages"]
        assert "What changed since the user's last message" in message["content"][0]["text"]

    async def test_the_conversation_is_threaded_per_user(self, wired):
        main, _, captured = wired

        await run_turn(main)

        assert captured["config"]["configurable"]["thread_id"] == "7"

    async def test_the_tools_are_bound_to_the_callers_credential(self, wired):
        main, _, captured = wired

        await run_turn(main)

        # Every tool the agent has, each bound for this turn only. Counted
        # against the registry rather than a literal: the roster grew from 13
        # to 22 in #995 and the number was never the point — that the binding
        # is per turn, and carries the caller's credential, is.
        from src.tools import build_agent_registry

        assert len(captured["tools"]) == len(build_agent_registry().names())
        bound = {t.name for t in captured["tools"]}
        assert {"search_text", "get_environment_facts"} <= bound
        # Both categories reach the agent in one turn (#995).
        assert {"load_entity", "select_entity"} <= bound


    async def test_it_never_writes_the_dev_search_log(self, wired):
        import main

        await run_turn(main)
        assert main.agent().search_log.enabled is False


class TestRefusalsAndFailures:
    async def test_a_turn_without_a_credential_is_refused(self, wired):
        main, server, _ = wired

        await run_turn(main, jwt=None)

        server.send_error_message.assert_awaited_once()
        server.send_final_answer.assert_not_awaited()

    async def test_a_failure_answers_rather_than_hanging(self, wired, monkeypatch):
        main, server, _ = wired
        monkeypatch.setattr(
            main.portal_sessions,
            "session_for",
            AsyncMock(side_effect=RuntimeError("Portal down")),
        )

        await run_turn(main)

        # The chat waits on one of these two; neither arriving leaves the user
        # staring at a spinner forever.
        server.send_error_message.assert_awaited_once()
        assert "Portal down" in server.send_error_message.await_args.args[1]

    async def test_the_error_carries_the_correlation_id(self, wired, monkeypatch):
        main, server, _ = wired
        monkeypatch.setattr(
            main.portal_sessions,
            "session_for",
            AsyncMock(side_effect=RuntimeError("nope")),
        )

        await run_turn(main, request_id="req-9")

        assert server.send_error_message.await_args.args[2] == "req-9"
