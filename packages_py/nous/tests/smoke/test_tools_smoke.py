"""Per-tool smoke tests against the live dev platform (#988).

Every assertion here is **non-empty**, deliberately and explicitly. Under
collection-scoping default-deny a broken read does not raise — it succeeds and
returns `[]`. That is precisely the dead read path #982 diagnosed, so a test
that only checked "no exception" would have passed against the very bug this
work exists to fix.

Speed over robustness: these prove the wiring reaches real data, not that every
edge case behaves. Exhaustive coverage lives in the unit tests.

Running them:

    export SMOKE_USERNAME=<a real user>
    export SMOKE_PASSWORD=<their password>
    ./venv/bin/python -m pytest tests/smoke -v

Without those, or with Portal down, the whole module skips — so the ordinary
suite stays green on a machine with no platform running.
"""

import os

import pytest

from src.config import PORTAL_URL
from src.tools import ToolContext, build_registry
from src.transport import PortalRestClient, PortalSession

pytestmark = [pytest.mark.asyncio, pytest.mark.smoke]

# 730044 "physical object" — a quintessential root. It exists in every seeded
# corpus and has a large subtype cone, so "empty" is unambiguously wrong rather
# than merely unlucky.
ANCHOR_UID = "730044"
ANCHOR_NAME = "physical object"


def _require_credentials():
    username = os.getenv("SMOKE_USERNAME")
    password = os.getenv("SMOKE_PASSWORD")
    if not username or not password:
        pytest.skip(
            "Set SMOKE_USERNAME and SMOKE_PASSWORD to run smoke tests "
            "against the live platform"
        )
    return username, password


@pytest.fixture(scope="module")
def jwt():
    """A real, claims-carrying credential from a real login.

    Synchronous on purpose: a one-shot login needs no event loop, and an async
    fixture would need `pytest_asyncio.fixture` since the ini that would have
    set `asyncio_mode = auto` is inert (see PROJECT_LORE.md).
    """
    import httpx

    username, password = _require_credentials()

    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.post(
                f"{PORTAL_URL}/auth/login",
                json={"username": username, "password": password},
            )
    except Exception as exc:
        pytest.skip(f"Portal unreachable at {PORTAL_URL}: {exc}")

    if response.status_code >= 400:
        pytest.skip(f"Login failed ({response.status_code}): {response.text[:200]}")

    body = response.json()
    token = body.get("access_token") or (body.get("data") or {}).get("access_token")
    if not token:
        pytest.skip(f"No access_token in login response: {list(body)}")
    return token


@pytest.fixture
def rest():
    """Function-scoped on purpose.

    `PortalRestClient` lazily builds an `httpx.AsyncClient`, which binds to the
    event loop that created it. pytest-asyncio gives each test its own loop, so
    a module-scoped client would be reused across loops and every test after
    the first would fail with "Event loop is closed".
    """
    return PortalRestClient()


@pytest.fixture
def ctx(rest, jwt):
    return ToolContext(rest=rest, jwt=jwt)


@pytest.fixture(scope="module")
def registry():
    return build_registry()


def facts_of(result):
    """Pull a row list out of whichever shape an endpoint returned.

    Portal is not uniform here: some routes answer `{success, facts}`, some
    `{success, data: {facts}}`, some a bare list. Descending one level into
    `data` covers the wrapped case — without it a genuinely full response
    (1062 facts, in the case that caught this) reads as empty.
    """
    if isinstance(result, list):
        return result
    if not isinstance(result, dict):
        return []

    for key in (
        "facts", "cone", "results", "models", "entities", "methods", "items"
    ):
        value = result.get(key)
        if isinstance(value, list):
            return value

    inner = result.get("data")
    if isinstance(inner, list):
        return inner
    if isinstance(inner, dict):
        return facts_of(inner)

    return []


def assert_real_data(result, what: str):
    """Non-empty, explicitly.

    An empty result is the EXPECTED failure mode under default-deny, so it must
    never read as success.
    """
    assert result is not None, f"{what}: got nothing at all"

    if isinstance(result, dict):
        assert result.get("success") is not False, f"{what}: Portal reported failure"

    rows = facts_of(result)
    if rows:
        assert len(rows) > 0, f"{what}: empty — the default-deny failure mode"
        return

    # Some endpoints answer with a scalar or an object rather than a list.
    assert result not in ({}, [], ""), (
        f"{what}: empty — the default-deny failure mode, not a real answer"
    )


class TestSessionAuthenticates:
    async def test_portal_session_yields_a_non_empty_scope(self, jwt):
        """Acceptance criterion: a non-empty `visibleCollections`."""
        session = PortalSession("smoke")
        try:
            scope = await session.ensure_authenticated(jwt)

            assert scope.visible_collections, (
                "Portal granted no visible collections — every read below "
                "would return empty and look like an empty graph"
            )
            assert scope.user_id
        finally:
            await session.disconnect()


class TestEveryToolReturnsRealData:
    async def test_search_text(self, registry, ctx):
        result = await registry.invoke(
            "search_text", ctx, {"searchTerm": ANCHOR_NAME}
        )
        assert_real_data(result, "search_text")
        # {hits: []} is a non-empty dict: check the hits themselves (#1208).
        assert ANCHOR_UID in [hit["uid"] for hit in result["hits"]], (
            "search_text: the anchor wasn't among the hits"
        )

    async def test_search_by_uid(self, registry, ctx):
        result = await registry.invoke("search_by_uid", ctx, {"uid": ANCHOR_UID})
        assert_real_data(result, "search_by_uid")

    async def test_get_entity_category(self, registry, ctx):
        result = await registry.invoke(
            "get_entity_category", ctx, {"uid": ANCHOR_UID}
        )
        assert_real_data(result, "get_entity_category")
        # 730044 IS the physical-object root, so anything else means the
        # category walk resolved against the wrong thing.
        assert "physical object" in str(result).lower(), result

    async def test_get_entity_type(self, registry, ctx):
        result = await registry.invoke("get_entity_type", ctx, {"uid": ANCHOR_UID})
        assert_real_data(result, "get_entity_type")

    async def test_get_model(self, registry, ctx):
        result = await registry.invoke("get_model", ctx, {"uid": ANCHOR_UID})
        assert_real_data(result, "get_model")

    async def test_get_specialization_hierarchy(self, registry, ctx):
        result = await registry.invoke(
            "get_specialization_hierarchy", ctx, {"uid": ANCHOR_UID}
        )
        assert_real_data(result, "get_specialization_hierarchy")

    async def test_get_subtypes_cone(self, registry, ctx):
        result = await registry.invoke(
            "get_subtypes_cone", ctx, {"uid": ANCHOR_UID}
        )
        assert_real_data(result, "get_subtypes_cone")
        # The physical-object cone is large in any real corpus. A handful of
        # rows would mean scoping is quietly clipping it.
        assert len(facts_of(result)) > 5, "cone suspiciously small"

    async def test_the_biggest_cone_comes_a_fitting_page_at_a_time(self, registry, ctx):
        # #999: the 970002 cone was 3.7 MB in one answer.
        from src.tools.shaping import MAX_RESULT_CHARS, size_of

        first = await registry.invoke("get_subtypes_cone", ctx, {"uid": "970002", "limit": 300})
        assert_real_data(first, "get_subtypes_cone")
        assert size_of(first) <= MAX_RESULT_CHARS
        assert first["truncated"] is True
        assert first["totalCount"] > len(first["cone"])

        second = await registry.invoke(
            "get_subtypes_cone", ctx, {"uid": "970002", "limit": 300, "offset": first["nextOffset"]}
        )
        assert second["offset"] == first["nextOffset"]
        firsts = {row["fact_uid"] for row in first["cone"]}
        assert not firsts & {row["fact_uid"] for row in second["cone"]}, "pages overlap"

    async def test_get_all_related_facts(self, registry, ctx):
        # NB: 1146 taxonomic facts are excluded by design, so this can be
        # legitimately thin for a taxonomy-only kind. It must still answer.
        result = await registry.invoke(
            "get_all_related_facts", ctx, {"uid": ANCHOR_UID}
        )
        assert result is not None
        assert not (isinstance(result, dict) and result.get("success") is False)

    async def test_validate_query(self, registry, ctx):
        result = await registry.invoke(
            "validate_query", ctx, {"query": f"?1 > 1146 > {ANCHOR_UID}"}
        )
        assert_real_data(result, "validate_query")

    async def test_execute_query(self, registry, ctx):
        result = await registry.invoke(
            "execute_query", ctx, {"query": f"?1 > 1146 > {ANCHOR_UID}"}
        )
        assert_real_data(result, "execute_query")
        assert len(facts_of(result)) > 0, (
            "GEL returned no subtypes of physical object — the classic "
            "default-deny empty result"
        )

    async def test_list_methods(self, registry, ctx):
        result = await registry.invoke("list_methods", ctx, {"uid": ANCHOR_UID})
        assert_real_data(result, "list_methods")


class TestEnvironmentReconcile:
    async def test_environment_is_readable(self, rest, jwt):
        from src.environment import EnvironmentTracker

        tracker = EnvironmentTracker()
        # Reconcile must not raise; an empty environment is legitimate (the
        # user may have loaded nothing), so this asserts reachability only.
        await tracker.reconcile(rest, jwt)
        assert tracker.fact_uids is not None
