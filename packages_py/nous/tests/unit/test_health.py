"""The NOUS health endpoint (#988).

Before this, the aiohttp app had no HTTP routes at all — socket.io was attached
and that was the whole surface — so "is NOUS up?" had no answer short of
opening a WebSocket.

The design decision worth pinning is `test_unreachable_portal_still_reports_healthy`:
NOUS starts BEFORE Portal in the documented order, so gating health on Portal
would make every clean boot flap unhealthy and teach whoever watches it to
ignore the signal.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp import web

from src.server.health import build_health_handler, register_health_routes

pytestmark = pytest.mark.asyncio


async def call(handler):
    response = await handler(MagicMock())
    import json

    return response.status, json.loads(response.body.decode())


class TestHealthBody:
    async def test_reports_the_service_as_healthy(self):
        status, body = await call(
            build_health_handler("http://portal.test", probe_portal=False)
        )

        assert status == 200
        assert body["status"] == "healthy"
        assert body["service"] == "nous"
        assert "uptime_seconds" in body

    async def test_reports_the_portal_url(self):
        _status, body = await call(
            build_health_handler("http://portal.test", probe_portal=False)
        )
        assert body["portal"]["url"] == "http://portal.test"

    async def test_reports_authenticated_session_count(self):
        # The single most useful number for telling "running" from "working".
        sessions = MagicMock()
        sessions._sessions = {"7": object(), "8": object()}

        _status, body = await call(
            build_health_handler(
                "http://portal.test", sessions=sessions, probe_portal=False
            )
        )

        assert body["portal"]["authenticated_sessions"] == 2

    async def test_session_count_is_omitted_when_unknown(self):
        _status, body = await call(
            build_health_handler("http://portal.test", probe_portal=False)
        )
        assert "authenticated_sessions" not in body["portal"]


class TestPortalProbe:
    async def test_reachable_portal_is_reported(self):
        response = MagicMock()
        response.status_code = 200
        client = AsyncMock()
        client.get = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=False)

        with patch("httpx.AsyncClient", return_value=client):
            _status, body = await call(build_health_handler("http://portal.test"))

        assert body["portal"]["reachable"] is True

    async def test_unreachable_portal_still_reports_healthy(self):
        # NOUS starts BEFORE Portal. Gating on Portal would make every clean
        # boot flap unhealthy, which trains people to ignore the signal.
        client = AsyncMock()
        client.get = AsyncMock(side_effect=Exception("connection refused"))
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=False)

        with patch("httpx.AsyncClient", return_value=client):
            status, body = await call(build_health_handler("http://portal.test"))

        assert status == 200
        assert body["status"] == "healthy"
        assert body["portal"]["reachable"] is False
        assert "connection refused" in body["portal"]["detail"]

    async def test_probe_uses_a_short_timeout(self):
        # A health check that blocks is worse than one reporting "unknown".
        from src.server.health import PORTAL_PROBE_TIMEOUT

        assert PORTAL_PROBE_TIMEOUT <= 5


class TestRouteRegistration:
    async def test_health_is_registered_on_the_app(self):
        app = web.Application()
        register_health_routes(app, "http://portal.test")

        paths = {
            resource.canonical
            for resource in app.router.resources()
        }
        assert "/health" in paths
