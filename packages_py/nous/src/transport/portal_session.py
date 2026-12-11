"""A Portal WebSocket session, held on behalf of one user.

What the session is FOR is narrow: authenticate as the user, learn their scope
and environment, and receive the environment event stream. Tool calls do not go
through here — they go over REST (`portal_rest`), because Portal's WS surface is
environment-centric and the actions that look like reads (`LOAD_*`) actually
MUTATE the user's environment.

Three constraints shape this file:

  * Portal starts AFTER NOUS in the documented startup order, so connecting at
    import or boot time is guaranteed to fail. Connection is lazy and retrying.
  * Portal's gateway times out acks at 30s, so our own timeout must sit under
    that or we wait on a socket Portal has already given up on.
  * Access tokens live 15 minutes. A session cached across turns will outlive
    its credential, so a session re-authenticates whenever the incoming
    credential differs from the one it holds.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional

import socketio

from ..config import PORTAL_URL
from .errors import (
    PortalAuthError,
    PortalRequestError,
    PortalScopeError,
    PortalUnavailableError,
)

logger = logging.getLogger(__name__)

# Portal's gateway gives up on an ack at 30s. Staying under that means a
# timeout here reflects a slow handler rather than a race with Portal's own
# deadline, which would otherwise look identical.
DEFAULT_ACK_TIMEOUT = 25.0

CONNECT_MAX_ATTEMPTS = 5
CONNECT_BASE_DELAY = 0.5


@dataclass
class SessionScope:
    """What Portal told us this session may see.

    `visible_collections` is the whole reason ADR-026 exists — Portal resolves
    it server-side from the JWT rather than trusting anything the client says.
    NOUS only ever reads it.
    """

    user_id: str
    visible_collections: List[str] = field(default_factory=list)
    default_collection_id: Optional[str] = None
    environment_id: Optional[str] = None
    client_id: Optional[str] = None

    @property
    def env_room(self) -> Optional[str]:
        """The room Portal joined this socket to, if any."""
        return f"env:{self.environment_id}" if self.environment_id else None


class PortalSession:
    """One authenticated socket for one user."""

    def __init__(self, user_id: str, url: str = None):
        self.user_id = user_id
        self.url = url or PORTAL_URL
        self.sio = socketio.AsyncClient(
            reconnection=True,
            reconnection_attempts=0,  # retry indefinitely; Portal restarts
            reconnection_delay=1,
        )
        self.scope: Optional[SessionScope] = None
        # The credential this session last authenticated WITH — not a cache to
        # reuse. Comparing against it is how a refreshed token gets noticed.
        self._authed_jwt: Optional[str] = None
        # Tracked separately from `sio.connected`: a reconnected socket is
        # connected but NOT authenticated, and conflating the two is what makes
        # the failure below silent.
        self._authenticated = False
        self._lock = asyncio.Lock()

        self.sio.on("connect", self._handle_connect)
        self.sio.on("disconnect", self._handle_disconnect)

    # -- connection ---------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self.sio.connected

    @property
    def authenticated(self) -> bool:
        return self._authenticated and self.scope is not None and self.sio.connected

    async def _handle_disconnect(self) -> None:
        """A dropped socket takes the whole session state with it.

        Portal keys its client map by socket id and joins the `env:<id>` room
        during auth; neither survives a reconnect. So the session is no longer
        authenticated the moment the socket goes, regardless of what we still
        hold locally.
        """
        if self._authenticated:
            logger.info(
                "Portal session for user %s disconnected; environment events "
                "will not resume until it re-authenticates",
                self.user_id,
            )
        self._authenticated = False

    async def _handle_connect(self) -> None:
        """Re-authenticate after an automatic reconnect.

        python-socketio reconnects on its own, but Portal joins the environment
        room and records the client ONLY inside its `auth` handler — which it
        does not re-run. Without this the session looks perfectly healthy
        (socket connected, scope still in hand) while receiving no environment
        events at all, and Portal's client map holds a stale entry under the
        previous socket id. Precisely the silent failure this transport exists
        to eliminate, so it must not be left to chance.
        """
        if self._authenticated or not self._authed_jwt:
            return

        try:
            async with self._lock:
                await self._authenticate(self._authed_jwt)
            logger.info(
                "Portal session for user %s re-authenticated after reconnect",
                self.user_id,
            )
        except Exception as exc:
            # Most likely the stored credential expired (15 minute TTL). The
            # next request carrying a fresh one re-authenticates normally.
            logger.warning(
                "Portal session for user %s could not re-authenticate after "
                "reconnect (%s); the next credentialed request will retry",
                self.user_id,
                exc,
            )

    async def _connect(self) -> None:
        """Connect, retrying — Portal may not be up yet."""
        if self.sio.connected:
            return

        last_error = None
        for attempt in range(CONNECT_MAX_ATTEMPTS):
            try:
                await self.sio.connect(self.url, transports=["websocket"])
                logger.info("Portal session connected for user %s", self.user_id)
                return
            except Exception as exc:  # socketio raises a grab-bag here
                last_error = exc
                delay = CONNECT_BASE_DELAY * (2**attempt)
                logger.debug(
                    "Portal connect attempt %d/%d failed (%s); retrying in %.1fs",
                    attempt + 1,
                    CONNECT_MAX_ATTEMPTS,
                    exc,
                    delay,
                )
                await asyncio.sleep(delay)

        raise PortalUnavailableError(
            f"Could not reach Portal at {self.url} after "
            f"{CONNECT_MAX_ATTEMPTS} attempts: {last_error}"
        )

    async def disconnect(self) -> None:
        if self.sio.connected:
            await self.sio.disconnect()
        self.scope = None
        self._authed_jwt = None
        self._authenticated = False

    # -- auth ---------------------------------------------------------------

    async def ensure_authenticated(self, jwt: str) -> SessionScope:
        """Authenticate as the holder of `jwt`, reusing the session if valid.

        Re-authenticates when the credential has changed. Portal's `handleAuth`
        rewrites the whole client-map entry, so re-auth over the same socket
        REPLACES the stored token rather than leaving a stale one behind.
        """
        if not jwt:
            raise PortalAuthError("A caller credential is required")

        async with self._lock:
            if self.authenticated and self._authed_jwt == jwt:
                return self.scope

            await self._connect()
            return await self._authenticate(jwt)

    async def _authenticate(self, jwt: str) -> SessionScope:
        """Emit `auth` and record the resulting scope. Caller holds the lock."""
        ack = await self._call("auth", {"jwt": jwt})

        visible = ack.get("visibleCollections") or []
        if not visible:
            # Guest JWTs land here by design (setup-only, so Portal resolves
            # them to no collections). Carrying on would build a session
            # whose every read returns [] and reads as an empty graph.
            raise PortalScopeError(
                f"Portal granted user {self.user_id} no visible collections; "
                "refusing to build a session that can read nothing"
            )

        self.scope = SessionScope(
            user_id=str(ack.get("userId", self.user_id)),
            visible_collections=visible,
            default_collection_id=ack.get("defaultCollectionId"),
            environment_id=ack.get("environmentId"),
            client_id=ack.get("clientId"),
        )
        self._authed_jwt = jwt
        self._authenticated = True

        logger.info(
            "Portal session authenticated for user %s (env=%s, %d collections)",
            self.scope.user_id,
            self.scope.environment_id,
            len(visible),
        )
        return self.scope

    # -- requests -----------------------------------------------------------

    async def _call(
        self, action: str, payload: Dict[str, Any], timeout: float = DEFAULT_ACK_TIMEOUT
    ) -> Dict[str, Any]:
        """Emit with an ack, in Portal's envelope.

        Request is `{id, type, payload}` — Portal's `handleMessage` reads
        `message.payload`. The ack is `{success, data, ...}`; the TS clients
        resolve it as `response.data || response` and so do we.
        """
        message = {
            "id": str(uuid.uuid4()),
            "type": "request",
            "service": "portal",
            "action": action,
            "payload": payload,
        }

        try:
            response = await self.sio.call(action, message, timeout=timeout)
        except asyncio.TimeoutError as exc:
            raise PortalUnavailableError(
                f"Portal did not answer '{action}' within {timeout}s"
            ) from exc

        if not isinstance(response, dict):
            return response

        if response.get("success") is False:
            error = response.get("error", "Request failed")
            if action == "auth":
                raise PortalAuthError(f"Portal rejected authentication: {error}")
            raise PortalRequestError(f"Portal '{action}' failed: {error}")

        return response.get("data", response)

    # -- events -------------------------------------------------------------

    def on(self, event: str, handler: Callable) -> None:
        """Subscribe to a pushed Portal event.

        Portal joins this socket to `env:<environmentId>` during auth and
        forwards the whole Aperture change stream there, so environment events
        arrive without any subscribe call of our own.

        **The handler gets the event body and nothing else.** Portal's gateway
        runs socket.io connection state recovery (`DEFAULT_CONFIG` in
        websocket-contracts' base gateway), which appends a replay offset to
        every broadcast as a final argument — a short random string. The
        JavaScript client strips it; python-socketio has no recovery support
        and hands it through. A one-argument handler then raised TypeError on
        every environment event, on the socket's own task where nothing
        surfaced it, and the tracker never saw a live change: reconcile healed
        the contents each turn, but without the `origin` that attributes them.
        Dropped here because every Portal event arrives through this method.
        """

        async def deliver(body: Any = None, *_recovery_offset: Any) -> None:
            result = handler(body)
            if asyncio.iscoroutine(result):
                await result

        self.sio.on(event, deliver)


class PortalSessionManager:
    """One session per user, created on demand.

    Keyed by user rather than by credential: a token refresh must land on the
    SAME session (so the environment subscription survives it), not spawn a
    second socket alongside the first.
    """

    def __init__(self, url: str = None):
        self.url = url or PORTAL_URL
        self._sessions: Dict[str, PortalSession] = {}
        self._lock = asyncio.Lock()

    async def session_for(self, user_id: str, jwt: str) -> PortalSession:
        async with self._lock:
            session = self._sessions.get(str(user_id))
            if session is None:
                session = PortalSession(str(user_id), url=self.url)
                self._sessions[str(user_id)] = session

        await session.ensure_authenticated(jwt)
        return session

    def get(self, user_id: str) -> Optional[PortalSession]:
        """An existing session, without creating or authenticating one."""
        return self._sessions.get(str(user_id))

    async def close(self) -> None:
        for session in list(self._sessions.values()):
            try:
                await session.disconnect()
            except Exception:
                logger.debug("Error closing Portal session", exc_info=True)
        self._sessions.clear()
