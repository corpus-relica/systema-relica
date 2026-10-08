"""Portal REST client, calling on behalf of the asking user.

Tool calls go over REST rather than the WebSocket session because Portal's WS
surface is environment-centric: it has no `get_entity_category`, `get_model`,
`get_entity_type`, `get_subtypes*`, `get_classified_facts`,
`get_facts_relating_entities`, `list_all_methods` or `get_kinds`, and the
actions that look like substitutes are `LOAD_*` — which MUTATE the user's
environment. Reading must not move the user's graph around.

Two things about Portal's REST surface drive the shape of this file:

  * A Bearer JWT is all it needs. Portal's `CollectionScopeInterceptor`
    re-resolves `visibleCollections` from the token server-side, so scope is
    never something NOUS asserts.
  * **Portal handlers catch their own errors and answer HTTP 200 with
    `{success: false, error}`.** Checking only the status code therefore treats
    a failed read as a successful empty one — which, under default-deny, is
    exactly the failure this whole revival is fixing.
"""

import logging
from typing import Any, Dict, Optional

import httpx

from ..config import PORTAL_URL
from .errors import PortalAuthError, PortalRequestError, PortalUnavailableError

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT = 30.0


class PortalRestClient:
    """Issues Portal REST calls carrying a caller's credential.

    The credential is passed per call and never stored. Access tokens live 15
    minutes, so a client-held token would go stale between turns while looking
    perfectly valid — and a stale credential fails as an empty read, not as an
    error.
    """

    def __init__(self, base_url: str = None, timeout: float = DEFAULT_TIMEOUT):
        self.base_url = (base_url or PORTAL_URL).rstrip("/")
        self.timeout = timeout
        self._client: Optional[httpx.AsyncClient] = None

    async def _http(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self.base_url, timeout=self.timeout
            )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
        self._client = None

    # -- verbs --------------------------------------------------------------

    async def get(
        self,
        path: str,
        jwt: str,
        params: Dict[str, Any] = None,
        timeout: Optional[float] = None,
    ) -> Any:
        return await self._request("GET", path, jwt, params=params, timeout=timeout)

    async def post(
        self,
        path: str,
        jwt: str,
        json: Dict[str, Any] = None,
        timeout: Optional[float] = None,
    ) -> Any:
        """`timeout` overrides the client's for this call only: a method
        script's dry run may take up to 90 s (#1264), far past the 30 s every
        read gets."""
        return await self._request("POST", path, jwt, json=json, timeout=timeout)

    # -- plumbing -----------------------------------------------------------

    async def _request(
        self,
        method: str,
        path: str,
        jwt: str,
        params: Dict[str, Any] = None,
        json: Dict[str, Any] = None,
        timeout: Optional[float] = None,
    ) -> Any:
        if not jwt:
            raise PortalAuthError(
                f"A caller credential is required for {method} {path}"
            )

        client = await self._http()
        # Drop None params rather than sending "None" as a literal.
        clean = {k: v for k, v in (params or {}).items() if v is not None}
        limit = timeout if timeout is not None else self.timeout

        try:
            response = await client.request(
                method,
                path,
                params=clean or None,
                json=json,
                headers={"Authorization": f"Bearer {jwt}"},
                timeout=limit,
            )
        except httpx.TimeoutException as exc:
            raise PortalUnavailableError(
                f"Portal did not answer {method} {path} within {limit}s"
            ) from exc
        except httpx.HTTPError as exc:
            raise PortalUnavailableError(
                f"Could not reach Portal for {method} {path}: {exc}"
            ) from exc

        return self._unwrap(response, method, path)

    def _unwrap(self, response: httpx.Response, method: str, path: str) -> Any:
        body = self._body(response)

        if response.status_code in (401, 403):
            raise PortalAuthError(
                f"Portal refused {method} {path}: {self._message(body)}"
            )

        if response.status_code >= 400:
            # 422 carries interpreter detail — {statusCode, message, entityUid,
            # methodName} — which is actionable and must survive intact.
            raise PortalRequestError(
                f"Portal {method} {path} failed ({response.status_code}): "
                f"{self._message(body)}",
                status=response.status_code,
                detail=body,
            )

        # Handlers catch their own errors and still answer 200. Without this a
        # failure is indistinguishable from an empty result.
        if isinstance(body, dict) and body.get("success") is False:
            raise PortalRequestError(
                f"Portal {method} {path} failed: {self._message(body)}",
                status=response.status_code,
                detail=body,
            )

        return body

    @staticmethod
    def _body(response: httpx.Response) -> Any:
        try:
            return response.json()
        except ValueError:
            return response.text

    @staticmethod
    def _message(body: Any) -> str:
        if isinstance(body, dict):
            return str(body.get("error") or body.get("message") or body)
        return str(body)
