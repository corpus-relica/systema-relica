"""Portal-mediated transport (ADR-026).

Portal is the only service NOUS talks to. Archivist and Aperture have no
authentication of any kind — identity and collection scope there are whatever
the payload claims — so NOUS reaching them directly would make an LLM-driven
service the author of its own authorization. Everything here rides the asking
user's own credential and lets Portal resolve scope server-side.

Two halves, per ADR-026:
  * `portal_session` — a WebSocket session per user, for auth and the
    environment event stream.
  * `portal_rest`    — REST for tool calls, because Portal's WS surface is
    environment-centric and its apparent read substitutes are `LOAD_*` actions
    that MUTATE the user's environment.
"""

from .errors import (
    PortalError,
    PortalAuthError,
    PortalScopeError,
    PortalUnavailableError,
    PortalRequestError,
)
from .portal_session import PortalSession, PortalSessionManager, SessionScope
from .portal_rest import PortalRestClient

__all__ = [
    "PortalError",
    "PortalAuthError",
    "PortalScopeError",
    "PortalUnavailableError",
    "PortalRequestError",
    "PortalSession",
    "PortalSessionManager",
    "SessionScope",
    "PortalRestClient",
]
