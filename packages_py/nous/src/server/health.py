"""HTTP health for NOUS.

The aiohttp app previously carried no routes at all — socket.io was attached
and that was the whole surface — so nothing could answer "is NOUS up?" without
opening a WebSocket.

Portal reachability is reported as INFORMATION, not as a gate. NOUS starts
before Portal in the documented order, so gating health on Portal would make
every clean boot flap unhealthy and train whoever watches it to ignore the
signal. The service being up and the service being useful are different
questions, and this endpoint answers both separately.
"""

import logging
import time
from typing import Any, Dict, Optional

from aiohttp import web

logger = logging.getLogger(__name__)

# Short on purpose: a health check that blocks is worse than one that reports
# "unknown".
PORTAL_PROBE_TIMEOUT = 2.0

_started_at = time.time()


async def _probe_portal(portal_url: str) -> Dict[str, Any]:
    try:
        import httpx

        async with httpx.AsyncClient(timeout=PORTAL_PROBE_TIMEOUT) as client:
            response = await client.get(f"{portal_url.rstrip('/')}/health")
        return {"url": portal_url, "reachable": response.status_code < 400}
    except Exception as exc:
        # Expected during startup — Portal comes up after NOUS.
        return {"url": portal_url, "reachable": False, "detail": str(exc)}


def build_health_handler(
    portal_url: str, sessions=None, probe_portal: bool = True
):
    """A handler closed over what it needs to report.

    `sessions` is an optional PortalSessionManager: how many users currently
    hold an authenticated Portal session is the most useful single number for
    telling "running" apart from "actually working".
    """

    async def handle_health(_request: web.Request) -> web.Response:
        body: Dict[str, Any] = {
            "status": "healthy",
            "service": "nous",
            "uptime_seconds": round(time.time() - _started_at, 1),
        }

        if probe_portal:
            body["portal"] = await _probe_portal(portal_url)
        else:
            body["portal"] = {"url": portal_url}

        if sessions is not None:
            body["portal"]["authenticated_sessions"] = len(
                getattr(sessions, "_sessions", {})
            )

        # Always 200: this reports NOUS's own liveness. Portal reachability
        # travels in the body, where a reader can weigh it.
        return web.json_response(body)

    return handle_health


def register_health_routes(
    app: web.Application, portal_url: str, sessions=None
) -> None:
    app.router.add_get("/health", build_health_handler(portal_url, sessions))
