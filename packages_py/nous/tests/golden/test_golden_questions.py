"""Golden questions against the live platform and a real model (#989).

These are the only tests that ask whether the agent **reasons**, rather than
whether the plumbing carries data. Everything else is scripted; here a real
model answers real questions about a real graph.

They assert on **structure, never prose**. "Mentions a UID that is genuinely a
subtype of 730044" is a claim about correctness; "says 'physical object is the
root of…'" is a claim about phrasing, and would fail on a reword that was in
every way an improvement. The failure this suite exists to catch is a
*confident wrong answer* — most of all a fabricated UID, which returns real
facts about the wrong entity with nothing anywhere to flag it.

Light on purpose: speed over robustness, per the issue. Each question costs a
real model call.

Running them:

    export SMOKE_USERNAME=<a real user>
    export SMOKE_PASSWORD=<their password>
    export ANTHROPIC_API_KEY=<key>   # or set NOUS_AGENT_MODEL
    ./venv/bin/python -m pytest tests/golden -v

Without those, or with Portal down, the module skips.
"""

import os
import re

import pytest
import pytest_asyncio

from src.agent import (
    NOUSAgent,
    TurnContext,
    build_system_prompt,
    grounding_resolver,
)
from src.config import PORTAL_URL
from src.environment import EnvironmentTracker
from src.tools import ToolContext, build_registry
from src.transport import PortalRestClient

pytestmark = [pytest.mark.asyncio, pytest.mark.golden]

# 730044 "physical object" — a quintessential root. Present in every seeded
# corpus with a large subtype cone, so an empty or missing answer about it is
# unambiguously wrong rather than merely unlucky.
ANCHOR_UID = 730044
ANCHOR_NAME = "physical object"


def _require(*names):
    missing = [n for n in names if not os.getenv(n)]
    if missing:
        pytest.skip(f"Set {', '.join(missing)} to run the golden questions")


@pytest.fixture(scope="module")
def jwt():
    """A real credential. Sync — a one-shot login needs no event loop."""
    import httpx

    _require("SMOKE_USERNAME", "SMOKE_PASSWORD")
    if not (os.getenv("ANTHROPIC_API_KEY") or os.getenv("NOUS_AGENT_MODEL")):
        pytest.skip("Set ANTHROPIC_API_KEY (or NOUS_AGENT_MODEL) to run these")

    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.post(
                f"{PORTAL_URL}/auth/login",
                json={
                    "username": os.environ["SMOKE_USERNAME"],
                    "password": os.environ["SMOKE_PASSWORD"],
                },
            )
    except Exception as exc:
        pytest.skip(f"Portal unreachable at {PORTAL_URL}: {exc}")

    if response.status_code >= 400:
        pytest.skip(f"Login failed ({response.status_code})")

    body = response.json()
    token = body.get("access_token") or (body.get("data") or {}).get("access_token")
    if not token:
        pytest.skip("Login returned no access token")
    return token


# `pytest_asyncio.fixture`, not `pytest.fixture`: asyncio_mode stays STRICT
# because pytest.ini is inert (setup.cfg header), so a plain async fixture
# errors at setup rather than running.
@pytest_asyncio.fixture
async def rest():
    client = PortalRestClient()
    yield client
    await client.aclose()


@pytest.fixture
def registry():
    return build_registry()


class Asker:
    """Runs one question and remembers what the agent did to answer it."""

    def __init__(self, agent, registry, ctx, tracker):
        self.agent = agent
        self.registry = registry
        self.ctx = ctx
        self.tracker = tracker
        self.turn_context = TurnContext(tracker)
        self.steps = []

    async def ask(self, question: str) -> str:
        grounding = await grounding_resolver.get(self.registry, self.ctx)

        async def record(step):
            self.steps.append(step)

        turn = await self.agent.run(
            ctx=self.ctx,
            message=question,
            thread_id="golden",
            system_prompt=build_system_prompt(
                grounding=grounding.render(),
                environment=self.turn_context.header(),
            ),
            on_step=record,
        )
        self.steps = turn.steps
        return turn.answer

    @property
    def tools_used(self):
        return {s.tool for s in self.steps if s.kind == "tool_call" and s.tool}

    def uids_in(self, text: str):
        """Every plausible UID the answer mentions."""
        return {int(m) for m in re.findall(r"\b(\d{4,12})\b", text)}

    @property
    def uids_seen(self):
        """UIDs the agent actually received from a tool, plus what it asked for."""
        seen = set()
        for step in self.steps:
            if step.kind == "tool_result" and step.result:
                seen |= {int(m) for m in re.findall(r"\b(\d{4,12})\b", str(step.result))}
            if step.kind == "tool_call" and step.args:
                seen |= {
                    int(m) for m in re.findall(r"\b(\d{4,12})\b", str(step.args))
                }
        return seen


@pytest_asyncio.fixture
async def asker(registry, rest, jwt):
    ctx = ToolContext(rest=rest, jwt=jwt, user_id="golden")
    tracker = EnvironmentTracker()
    await tracker.reconcile(rest, jwt)
    return Asker(NOUSAgent(registry=registry), registry, ctx, tracker)


class TestGoldenQuestions:
    async def test_it_resolves_a_name_to_the_right_entity(self, asker):
        answer = await asker.ask(
            f"What is '{ANCHOR_NAME}'? Give me its UID."
        )

        assert str(ANCHOR_UID) in answer
        # It had to look it up — the UID is not in the question.
        assert asker.tools_used

    async def test_it_reports_the_category_of_a_known_entity(self, asker):
        answer = await asker.ask(
            f"What quintessential category is entity {ANCHOR_UID}?"
        )

        assert ANCHOR_NAME in answer.lower()
        # The category comes from the graph's own classification chain, not
        # from the model's memory of Gellish.
        assert asker.tools_used & {
            "get_entity_category",
            "get_model",
            "get_specialization_hierarchy",
        }

    async def test_it_distinguishes_a_kind_from_an_individual(self, asker):
        answer = await asker.ask(
            f"Is entity {ANCHOR_UID} a kind or an individual? One word, then why."
        )

        lowered = answer.lower()
        assert "kind" in lowered
        # The bifurcation is the single most useful distinction in the graph;
        # getting it backwards makes every following question nonsense.
        assert "individual" not in lowered.split("kind")[0]

    async def test_it_names_real_subtypes_and_invents_none(self, asker):
        # THE test. A fabricated UID is very likely to be a real entity — just
        # the wrong one — and the graph answers about it cheerfully. Nothing in
        # the stack flags it, so this is where it gets caught.
        answer = await asker.ask(
            f"Name three subtypes of {ANCHOR_UID} ({ANCHOR_NAME}), with UIDs."
        )

        mentioned = asker.uids_in(answer)
        assert mentioned, "answered with no UIDs at all"

        invented = mentioned - asker.uids_seen - {ANCHOR_UID}
        assert not invented, (
            f"answer cites UIDs no tool ever returned: {sorted(invented)} — "
            "these look authoritative and are not"
        )

    async def test_it_answers_a_deixis_question_from_the_header(self, asker):
        # Criterion 3. The question never names the entity; the selection in
        # the always-on header is the only thing that says what "this" is.
        if not asker.tracker.selected_entity_uid:
            pytest.skip("Nothing selected in the live environment to point at")

        answer = await asker.ask("What is this? Include its UID.")

        assert str(asker.tracker.selected_entity_uid) in answer

    async def test_it_reports_a_cone_load_that_happened_mid_conversation(
        self, asker
    ):
        # Criterion 4. The load is simulated at the tracker rather than driven
        # through Viewfinder, so this stays a test of whether the agent NOTICES
        # and reports it — the UI path is verified live.
        await asker.ask("Hello.")

        await asker.tracker._on_loaded(
            {
                "payload": {
                    "facts": [
                        {
                            "fact_uid": 90_000 + i,
                            "rel_type_uid": 1146,
                            "rel_type_name": "is a specialization of",
                            "rh_object_name": ANCHOR_NAME,
                        }
                        for i in range(312)
                    ]
                }
            }
        )

        answer = await asker.ask("Did anything just change in my environment?")

        assert "312" in answer

    async def test_it_says_so_rather_than_inventing_when_nothing_matches(
        self, asker
    ):
        # The honest-failure case. A model that fabricates here is worse than
        # one that refuses, because under default-deny "I found nothing" and
        # "you cannot see it" are the same observation.
        answer = await asker.ask(
            "Find the entity named 'zzqqxx nonexistent kind' and give me its UID."
        )

        lowered = answer.lower()
        assert any(
            phrase in lowered
            for phrase in ("no ", "not find", "nothing", "could not", "does not")
        ), f"expected an admission of no result, got: {answer[:200]}"
