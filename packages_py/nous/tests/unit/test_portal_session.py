"""The Portal WebSocket session (#988).

The load-bearing assertion here is `test_empty_scope_is_refused`. Under
collection-scoping default-deny an unscoped read SUCCEEDS and returns `[]`, so
a session built on an empty scope produces tools that all cheerfully report
"nothing found". That is precisely the dead read path #982 diagnosed, and it
must fail loudly at the session boundary rather than propagate as data.
"""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock

from src.transport.portal_session import (
    PortalSession,
    PortalSessionManager,
    DEFAULT_ACK_TIMEOUT,
)
from src.transport.errors import (
    PortalAuthError,
    PortalScopeError,
    PortalUnavailableError,
    PortalRequestError,
)

pytestmark = pytest.mark.asyncio


def ok(data):
    """Portal's success envelope, as `toResponse` builds it."""
    return {"id": "x", "type": "response", "success": True, "data": data}


def fail(error):
    return {"id": "x", "type": "response", "success": False, "error": error}


AUTH_OK = ok(
    {
        "token": "socket-token",
        "userId": "7",
        "environmentId": "12",
        "clientId": "portal-socket-abc",
        "visibleCollections": ["500001", "500002"],
        "defaultCollectionId": "500001",
    }
)


@pytest.fixture
def session():
    """A session whose socket is a double — no real Portal involved."""
    s = PortalSession("7", url="http://portal.test")
    s.sio = MagicMock()
    s.sio.connected = True
    s.sio.connect = AsyncMock()
    s.sio.disconnect = AsyncMock()
    s.sio.call = AsyncMock(return_value=AUTH_OK)
    s.sio.on = MagicMock()
    return s


class TestAuthentication:
    async def test_scope_comes_off_the_auth_ack(self, session):
        scope = await session.ensure_authenticated("jwt-1")

        # Everything the session needs is in the ack — no follow-up call.
        assert scope.visible_collections == ["500001", "500002"]
        assert scope.default_collection_id == "500001"
        assert scope.environment_id == "12"
        assert scope.client_id == "portal-socket-abc"
        assert scope.user_id == "7"
        assert session.authenticated

    async def test_env_room_is_derived_not_joined(self, session):
        # Portal joins the socket server-side during auth; we only need the
        # name so the event stream can be attributed.
        scope = await session.ensure_authenticated("jwt-1")
        assert scope.env_room == "env:12"

    async def test_request_rides_portals_envelope(self, session):
        await session.ensure_authenticated("jwt-1")

        event, message = session.sio.call.call_args.args
        assert event == "auth"
        assert message["type"] == "request"
        # Portal's handleMessage reads message.payload — a bare body is dropped.
        assert message["payload"] == {"jwt": "jwt-1"}
        assert "id" in message

    async def test_ack_timeout_stays_under_portals_own(self, session):
        await session.ensure_authenticated("jwt-1")
        timeout = session.sio.call.call_args.kwargs["timeout"]
        # Portal's gateway gives up at 30s. Meeting or exceeding it makes our
        # timeout race Portal's, and the two are indistinguishable to a caller.
        assert timeout < 30
        assert timeout == DEFAULT_ACK_TIMEOUT

    async def test_missing_credential_is_refused(self, session):
        with pytest.raises(PortalAuthError):
            await session.ensure_authenticated("")
        session.sio.call.assert_not_awaited()

    async def test_portal_rejection_surfaces_as_auth_error(self, session):
        session.sio.call = AsyncMock(return_value=fail("Invalid JWT"))
        with pytest.raises(PortalAuthError, match="Invalid JWT"):
            await session.ensure_authenticated("jwt-bad")

    async def test_empty_scope_is_refused(self, session):
        # Guest JWTs resolve to no collections by design. A session built on
        # this would answer every question with "nothing found".
        session.sio.call = AsyncMock(return_value=ok({**AUTH_OK["data"], "visibleCollections": []}))

        with pytest.raises(PortalScopeError):
            await session.ensure_authenticated("jwt-guest")

        assert not session.authenticated

    async def test_absent_scope_key_is_refused_too(self, session):
        session.sio.call = AsyncMock(
            return_value=ok({"userId": "7", "environmentId": "12"})
        )
        with pytest.raises(PortalScopeError):
            await session.ensure_authenticated("jwt-1")


class TestCredentialRefresh:
    async def test_same_credential_reuses_the_session(self, session):
        await session.ensure_authenticated("jwt-1")
        await session.ensure_authenticated("jwt-1")

        assert session.sio.call.await_count == 1

    async def test_changed_credential_reauthenticates(self, session):
        # Access tokens live 15 minutes, so a session cached across turns
        # outlives its credential. A refreshed token must re-auth.
        await session.ensure_authenticated("jwt-1")
        await session.ensure_authenticated("jwt-2-refreshed")

        assert session.sio.call.await_count == 2
        assert session.sio.call.call_args.args[1]["payload"]["jwt"] == "jwt-2-refreshed"

    async def test_reauth_happens_on_the_same_socket(self, session):
        # Not a new connection — the environment subscription must survive a
        # token refresh.
        await session.ensure_authenticated("jwt-1")
        await session.ensure_authenticated("jwt-2")

        assert session.sio.connect.await_count == 0  # already connected

    async def test_concurrent_callers_authenticate_once(self, session):
        slow = asyncio.Event()

        async def gated(*_args, **_kwargs):
            await slow.wait()
            return AUTH_OK

        session.sio.call = AsyncMock(side_effect=gated)

        first = asyncio.create_task(session.ensure_authenticated("jwt-1"))
        second = asyncio.create_task(session.ensure_authenticated("jwt-1"))
        await asyncio.sleep(0)
        slow.set()
        await asyncio.gather(first, second)

        # The lock must collapse these; two auths would leave Portal holding
        # two client-map entries for one socket.
        assert session.sio.call.await_count == 1


@pytest.fixture
def no_backoff(monkeypatch):
    """Collapse the reconnect backoff so retry tests do not really wait."""
    monkeypatch.setattr(
        "src.transport.portal_session.asyncio.sleep", AsyncMock()
    )


class TestReconnect:
    """Found live: a long-lived session silently stopped receiving events.

    Portal joins the `env:<id>` room and records the client ONLY inside its
    `auth` handler, and it does not re-run that on reconnect. python-socketio
    reconnects by itself, so the session came back connected, still holding a
    valid scope, reporting `authenticated` — and in no room at all. Reads kept
    working (those are REST), so nothing looked wrong; only the environment
    stream was dead.
    """

    async def test_a_dropped_socket_is_no_longer_authenticated(self, session):
        await session.ensure_authenticated("jwt-1")
        assert session.authenticated

        await session._handle_disconnect()

        # Scope is still in hand and the mock still says connected — but
        # Portal has forgotten this socket, so we must not claim otherwise.
        assert not session.authenticated

    async def test_reconnect_re_authenticates(self, session):
        await session.ensure_authenticated("jwt-1")
        await session._handle_disconnect()

        await session._handle_connect()

        assert session.authenticated
        assert session.sio.call.await_count == 2  # the original, plus re-auth

    async def test_reconnect_replays_the_same_credential(self, session):
        await session.ensure_authenticated("jwt-1")
        await session._handle_disconnect()
        await session._handle_connect()

        assert session.sio.call.call_args.args[1]["payload"]["jwt"] == "jwt-1"

    async def test_an_expired_credential_does_not_raise_on_reconnect(self, session):
        # Tokens live 15 minutes, so a reconnect after an idle spell will often
        # carry a dead one. That must not blow up an event handler — the next
        # credentialed request re-authenticates normally.
        await session.ensure_authenticated("jwt-1")
        await session._handle_disconnect()
        session.sio.call = AsyncMock(return_value=fail("jwt expired"))

        await session._handle_connect()  # must not raise

        assert not session.authenticated

    async def test_a_connect_with_no_prior_auth_does_nothing(self, session):
        # First connect during ensure_authenticated: there is no stored
        # credential yet, and auth is about to happen anyway.
        await session._handle_connect()
        session.sio.call.assert_not_awaited()

    async def test_reconnect_does_not_re_authenticate_a_live_session(self, session):
        await session.ensure_authenticated("jwt-1")

        await session._handle_connect()

        assert session.sio.call.await_count == 1


class TestConnection:
    async def test_connect_retries_then_gives_up(self, no_backoff):
        # Portal starts AFTER NOUS, so early failures are expected, not fatal.
        s = PortalSession("7", url="http://portal.test")
        s.sio = MagicMock()
        s.sio.connected = False
        s.sio.connect = AsyncMock(side_effect=ConnectionError("refused"))

        with pytest.raises(PortalUnavailableError):
            await s.ensure_authenticated("jwt-1")

        assert s.sio.connect.await_count > 1

    async def test_connect_succeeds_on_a_later_attempt(self, no_backoff):
        s = PortalSession("7", url="http://portal.test")
        s.sio = MagicMock()
        s.sio.connected = False
        s.sio.on = MagicMock()

        attempts = {"n": 0}

        async def flaky(*_args, **_kwargs):
            attempts["n"] += 1
            if attempts["n"] < 3:
                raise ConnectionError("Portal not up yet")
            s.sio.connected = True

        s.sio.connect = AsyncMock(side_effect=flaky)
        s.sio.call = AsyncMock(return_value=AUTH_OK)

        scope = await s.ensure_authenticated("jwt-1")
        assert scope.visible_collections == ["500001", "500002"]

    async def test_ack_timeout_reads_as_unavailable(self, session):
        session.sio.call = AsyncMock(side_effect=asyncio.TimeoutError())
        with pytest.raises(PortalUnavailableError, match="did not answer"):
            await session.ensure_authenticated("jwt-1")


class TestPushedEvents:
    """Portal's gateway runs socket.io connection state recovery, which
    appends a replay offset to every broadcast. python-socketio passes it
    through as a second argument; before it was dropped, every environment
    event crashed the tracker's one-argument handlers with TypeError, silently,
    on the socket's own task. Dispatched through python-socketio's real event
    path, not a double — the double is what would hide this."""

    # Aperture's shapes (aperture.gateway.ts), wrapped as Portal forwards them.
    ENTITY_SELECTED = {
        "payload": {"uid": "1000000081", "userId": 7, "environmentId": "12", "origin": "agent"}
    }
    FACTS_LOADED = {
        "payload": {
            "facts": [{"fact_uid": "7", "lh_object_uid": "1", "rel_type_uid": "1225", "rh_object_uid": "2"}],
            "environmentId": "12",
            "origin": "agent",
        }
    }

    @staticmethod
    def tracked():
        from src.environment import EnvironmentTracker

        session = PortalSession("7", url="http://portal.test")
        tracker = EnvironmentTracker(environment_id="12")
        tracker.subscribe(session)
        return session, tracker

    async def test_an_event_carrying_a_recovery_offset_reaches_the_tracker(self):
        session, tracker = self.tracked()

        # Exactly what the live Portal sends: the body, then the offset.
        await session.sio._trigger_event("system:selectedEntity", "/", self.ENTITY_SELECTED, "Q3b3ZIs")
        await session.sio._trigger_event("system:loadedFacts", "/", self.FACTS_LOADED, "Q3b3ZIt")

        assert tracker.selected_entity_uid == "1000000081"
        assert "7" in tracker.facts

    async def test_the_origin_survives_so_changes_stay_attributed(self):
        session, tracker = self.tracked()
        marker = tracker.checkpoint()

        await session.sio._trigger_event("system:loadedFacts", "/", self.FACTS_LOADED, "Q3b3ZIt")

        [batch] = tracker.diff_since(marker).loaded
        assert batch.by_agent

    async def test_an_event_without_an_offset_still_arrives(self):
        # A Portal with recovery off, or an event socket.io does not buffer.
        session, tracker = self.tracked()

        await session.sio._trigger_event("system:selectedEntity", "/", self.ENTITY_SELECTED)

        assert tracker.selected_entity_uid == "1000000081"

    async def test_a_plain_function_handler_works_too(self):
        session = PortalSession("7", url="http://portal.test")
        seen = []
        session.on("entity:renamed", seen.append)

        await session.sio._trigger_event("entity:renamed", "/", {"data": {"new_name": "x"}}, "off")

        assert seen == [{"data": {"new_name": "x"}}]


class TestSessionManager:
    async def test_one_session_per_user(self, monkeypatch):
        built = []

        def fake_session(user_id, url=None):
            s = MagicMock()
            s.ensure_authenticated = AsyncMock()
            s.user_id = user_id
            built.append(s)
            return s

        monkeypatch.setattr(
            "src.transport.portal_session.PortalSession", fake_session
        )
        mgr = PortalSessionManager(url="http://portal.test")

        a1 = await mgr.session_for("7", "jwt-1")
        a2 = await mgr.session_for("7", "jwt-1")
        b1 = await mgr.session_for("8", "jwt-other")

        assert a1 is a2
        assert b1 is not a1
        assert len(built) == 2

    async def test_refresh_lands_on_the_existing_session(self, monkeypatch):
        # Keyed by user, not by credential — otherwise a token refresh would
        # spawn a second socket and orphan the environment subscription.
        made = []

        def fake_session(user_id, url=None):
            s = MagicMock()
            s.ensure_authenticated = AsyncMock()
            made.append(s)
            return s

        monkeypatch.setattr(
            "src.transport.portal_session.PortalSession", fake_session
        )
        mgr = PortalSessionManager(url="http://portal.test")

        first = await mgr.session_for("7", "jwt-1")
        second = await mgr.session_for("7", "jwt-2-refreshed")

        assert first is second
        assert len(made) == 1
        second.ensure_authenticated.assert_awaited_with("jwt-2-refreshed")

    async def test_get_does_not_create(self):
        mgr = PortalSessionManager(url="http://portal.test")
        assert mgr.get("7") is None
