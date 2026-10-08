"""The Portal REST client (#988).

The assertion that earns its keep is `test_success_false_body_raises`: Portal's
REST handlers catch their own exceptions and answer **HTTP 200** with
`{success: false, error}`. A client that trusts the status code reads a failed
call as a successful empty one — and under collection-scoping default-deny,
"successful and empty" is exactly what a broken read path looks like.
"""

import httpx
import pytest

from src.transport.portal_rest import PortalRestClient
from src.transport.errors import (
    PortalAuthError,
    PortalRequestError,
    PortalUnavailableError,
)

pytestmark = pytest.mark.asyncio


def client_returning(handler) -> PortalRestClient:
    """A REST client whose transport is a stub, so no Portal is needed."""
    rest = PortalRestClient(base_url="http://portal.test")
    rest._client = httpx.AsyncClient(
        base_url="http://portal.test",
        transport=httpx.MockTransport(handler),
    )
    return rest


class TestCredential:
    async def test_bearer_header_is_set(self):
        seen = {}

        def handler(request):
            seen["auth"] = request.headers.get("authorization")
            return httpx.Response(200, json={"facts": []})

        await client_returning(handler).get("/fact/all-related", "jwt-abc")
        assert seen["auth"] == "Bearer jwt-abc"

    async def test_missing_credential_never_reaches_the_wire(self):
        def handler(request):  # pragma: no cover - must not run
            raise AssertionError("request should not have been sent")

        with pytest.raises(PortalAuthError):
            await client_returning(handler).get("/fact/all-related", "")

    async def test_credential_is_not_retained_between_calls(self):
        # Access tokens live 15 minutes. A client-held token goes stale between
        # turns while still looking valid — and a stale token fails as an empty
        # read, not as an error.
        seen = []

        def handler(request):
            seen.append(request.headers.get("authorization"))
            return httpx.Response(200, json={})

        rest = client_returning(handler)
        await rest.get("/x", "jwt-first")
        await rest.get("/x", "jwt-second")

        assert seen == ["Bearer jwt-first", "Bearer jwt-second"]


class TestErrorMapping:
    async def test_success_false_body_raises(self):
        # HTTP 200 + {success: false} is Portal's normal failure shape.
        def handler(request):
            return httpx.Response(
                200, json={"success": False, "error": "uid parameter is required"}
            )

        with pytest.raises(PortalRequestError, match="uid parameter is required"):
            await client_returning(handler).get("/fact/classified", "jwt")

    async def test_success_true_body_passes_through(self):
        def handler(request):
            return httpx.Response(200, json={"success": True, "facts": [{"uid": 1}]})

        body = await client_returning(handler).get("/fact/classified", "jwt")
        assert body["facts"] == [{"uid": 1}]

    async def test_body_without_success_key_passes_through(self):
        # Not every endpoint uses the wrapper; absence must not read as failure.
        def handler(request):
            return httpx.Response(200, json={"uid": 730044, "name": "physical object"})

        body = await client_returning(handler).get("/model/730044", "jwt")
        assert body["name"] == "physical object"

    async def test_401_is_an_auth_error(self):
        def handler(request):
            return httpx.Response(401, json={"message": "Unauthorized"})

        with pytest.raises(PortalAuthError):
            await client_returning(handler).get("/x", "jwt-expired")

    async def test_403_is_an_auth_error(self):
        def handler(request):
            return httpx.Response(403, json={"message": "Forbidden"})

        with pytest.raises(PortalAuthError):
            await client_returning(handler).get("/x", "jwt")

    async def test_422_keeps_interpreter_detail(self):
        # {statusCode, message, entityUid, methodName} is actionable and must
        # not be flattened into a bare string.
        detail = {
            "statusCode": 422,
            "message": "Expected numeric UID for $entityRef",
            "entityUid": 12345,
            "methodName": "enterState",
        }

        def handler(request):
            return httpx.Response(422, json=detail)

        with pytest.raises(PortalRequestError) as caught:
            await client_returning(handler).post("/method/invoke", "jwt", json={})

        assert caught.value.status == 422
        assert caught.value.detail["methodName"] == "enterState"
        assert "Expected numeric UID" in str(caught.value)

    async def test_500_is_a_request_error(self):
        def handler(request):
            return httpx.Response(500, text="Internal Server Error")

        with pytest.raises(PortalRequestError) as caught:
            await client_returning(handler).get("/x", "jwt")
        assert caught.value.status == 500

    async def test_timeout_reads_as_unavailable(self):
        def handler(request):
            raise httpx.ConnectTimeout("timed out")

        with pytest.raises(PortalUnavailableError):
            await client_returning(handler).get("/x", "jwt")

    async def test_connect_error_reads_as_unavailable(self):
        # Portal starts after NOUS; a refused connection is expected early on.
        def handler(request):
            raise httpx.ConnectError("connection refused")

        with pytest.raises(PortalUnavailableError):
            await client_returning(handler).get("/x", "jwt")


class TestParams:
    async def test_none_params_are_dropped(self):
        # Left in, httpx serializes them as the literal string "None".
        seen = {}

        def handler(request):
            seen["url"] = str(request.url)
            return httpx.Response(200, json={})

        await client_returning(handler).get(
            "/fact/all-related", "jwt", params={"uid": 730044, "depth": None}
        )

        assert "uid=730044" in seen["url"]
        assert "depth" not in seen["url"]

    async def test_post_sends_json_body(self):
        seen = {}

        def handler(request):
            seen["body"] = request.content
            return httpx.Response(200, json={"facts": []})

        await client_returning(handler).post(
            "/query/execute", "jwt", json={"query": "?1 > 1146 > 730044"}
        )
        assert b"1146" in seen["body"]


class TestTimeout:
    # A method script's dry run may take up to 90 s (#1264); every other call
    # keeps the client's 30 s.
    async def test_a_call_may_wait_longer_than_the_client(self):
        seen = {}

        def handler(request):
            seen["timeout"] = request.extensions["timeout"]
            return httpx.Response(201, json={"success": True, "data": {}})

        await client_returning(handler).post("/method/dry-run-script", "jwt", json={}, timeout=120)
        assert seen["timeout"]["read"] == 120

    async def test_other_calls_keep_the_client_timeout(self):
        seen = {}

        def handler(request):
            seen["timeout"] = request.extensions["timeout"]
            return httpx.Response(200, json={})

        await client_returning(handler).get("/x", "jwt")
        assert seen["timeout"]["read"] == 30.0

    async def test_the_timeout_message_names_the_call_limit(self):
        def handler(request):
            raise httpx.ReadTimeout("timed out")

        with pytest.raises(PortalUnavailableError, match="within 120s"):
            await client_returning(handler).post("/x", "jwt", json={}, timeout=120)
