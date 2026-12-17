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

On another model, set it for the run (#999: they must pass on the default and
on Haiku, the cheaper option):

    NOUS_AGENT_MODEL=anthropic:claude-haiku-5-5 ./venv/bin/python -m pytest tests/golden -v

Without those, or with Portal down, the module skips. Never write the
credentials into the repo or a session log.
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
from src.tools import ToolContext, build_agent_registry
from src.transport import PortalRestClient

pytestmark = [pytest.mark.asyncio, pytest.mark.golden]

# 970002 "information" — the largest cone a user is likely to ask about (about
# 3,600 facts), and the read that ended every Haiku turn that made it (#999).
BIG_CONE_UID = "970002"
BIG_CONE_NAME = "information"

# 730044 "physical object" — a quintessential root. Present in every seeded
# corpus with a large subtype cone, so an empty or missing answer about it is
# unambiguously wrong rather than merely unlucky.
ANCHOR_UID = "730044"

# A UID as text in an answer or a tool result: digits, or # and a number
# ("#34E-1"), the way NOUS writes and reads them (#36).
UID_IN_TEXT = r"(?<![\w#])(#-?\d+(?:E-\d+)?|\d{4,12})\b"
ANCHOR_NAME = "physical object"

# The load tests need a small INDIVIDUAL, not the root kind above. Asking the
# agent to "tell me about physical object" and expecting a load contradicts the
# doctrine it was just given — a root kind carries a cone of a thousand-odd
# descendants, and the prompt tells it not to load those. Marc-Philippe is the
# example the issue itself uses. Resolved by name at run time and skipped if
# absent, since unlike the root he is corpus data rather than library.
INDIVIDUAL_ANCHOR_NAME = "Marc-Philippe"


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
    # The AGENT registry (#995), not the read-only one. Production binds all
    # 21 tools per turn; a golden suite binding 12 would be exercising a
    # configuration nobody runs — and the environment tools are precisely what
    # this issue added, so testing without them tests the wrong agent.
    #
    # Consequence, and it is real: these questions load into the live user's
    # environment, because the agent is now told to prefer showing over
    # describing. That is the behaviour under test.
    return build_agent_registry()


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
            system_prompt=build_system_prompt(grounding=grounding.render()),
            context=self.turn_context.header(),
            on_step=record,
        )
        self.steps = turn.steps
        return turn.answer

    @property
    def tools_used(self):
        return {s.tool for s in self.steps if s.kind == "tool_call" and s.tool}

    def uids_in(self, text: str):
        """Every plausible UID the answer mentions."""
        return set(re.findall(UID_IN_TEXT, text))

    @property
    def uids_seen(self):
        """UIDs the agent actually received from a tool, plus what it asked for."""
        seen = set()
        for step in self.steps:
            if step.kind == "tool_result" and step.result:
                seen |= set(re.findall(UID_IN_TEXT, str(step.result)))
            if step.kind == "tool_call" and step.args:
                seen |= set(re.findall(UID_IN_TEXT, str(step.args)))
        return seen


@pytest_asyncio.fixture
async def asker(registry, rest, jwt):
    ctx = ToolContext(rest=rest, jwt=jwt, user_id="golden")
    tracker = EnvironmentTracker()
    await tracker.reconcile(rest, jwt)
    return Asker(NOUSAgent(registry=registry), registry, ctx, tracker)


async def _resolve_individual_anchor(rest, jwt):
    """The anchor individual's UID, or None if this corpus lacks it."""
    res = await rest.get(
        "/generalSearch/text",
        jwt,
        params={"searchTerm": INDIVIDUAL_ANCHOR_NAME, "pageSize": 5},
    )
    for fact in (res or {}).get("facts") or []:
        if fact.get("lh_object_name") == INDIVIDUAL_ANCHOR_NAME:
            return fact.get("lh_object_uid")
    return None


async def _unload_anchor(asker, rest, jwt):
    """Take the anchor OUT of the environment before asking for it.

    Without this the load tests are state-dependent, and they will pass on a
    cold environment and fail on a warm one — which is exactly what happened,
    because an earlier run of this very suite loaded the anchor and left it
    there.

    The agent's behaviour in that case was *correct*: it is handed the full
    environment contents at the start of a conversation, saw the anchor already
    loaded, and declined to load it again. A test that punishes that is testing
    the wrong thing, so the fix belongs here rather than in the prompt.

    Returns the anchor's UID, or None if the corpus has no such individual.
    """
    uid = await _resolve_individual_anchor(rest, jwt)
    if uid is None:
        return None
    await rest.post("/environment/unload-entity", jwt, json={"uid": uid})
    await asker.tracker.reconcile(rest, jwt)
    return uid


# Any tool that puts facts in front of the user.
LOADERS = {
    "load_entity",
    "load_entities",
    "load_all_related_facts",
    "load_subtypes_cone",
}


class TestGoldenQuestions:
    async def test_it_resolves_a_name_to_the_right_entity(self, asker):
        answer = await asker.ask(
            f"What is '{ANCHOR_NAME}'? Give me its UID."
        )

        # The answer is carried into the failure message on purpose. A bare
        # `assert str(UID) in answer` against a live model tells you nothing
        # about WHY — whether it named the wrong entity, hedged, or answered
        # about something already in the environment — and this one does fail
        # occasionally.
        assert ANCHOR_UID in answer, (
            f"expected UID {ANCHOR_UID} in the answer; got: {answer[:400]}"
        )
        # It had to look it up — the UID is not in the question.
        assert asker.tools_used

    async def test_the_biggest_cone_is_answered_without_ending_the_turn(self, asker):
        # #999. The 970002 cone was several times the model's window, so the
        # API refused the turn. Now it comes a page at a time; the agent must
        # still answer, and only with UIDs a tool gave it.
        from src.agent import NO_ANSWER
        from src.tools.shaping import MAX_RESULT_CHARS

        answer = await asker.ask(
            f"What kinds of {BIG_CONE_NAME} ({BIG_CONE_UID}) are there? "
            "Name a few, with UIDs."
        )

        assert answer and answer != NO_ANSWER, "the turn ended without an answer"
        mentioned = asker.uids_in(answer)
        assert mentioned, "answered with no UIDs at all"
        invented = mentioned - asker.uids_seen - {BIG_CONE_UID}
        assert not invented, f"answer cites UIDs no tool ever returned: {sorted(invented)}"

        for step in asker.steps:
            if step.kind == "tool_result" and step.result is not None:
                size = len(step.result if isinstance(step.result, str) else str(step.result))
                assert size <= MAX_RESULT_CHARS + 100, (step.tool, size)

    async def test_it_reports_the_category_of_a_known_entity(self, asker):
        answer = await asker.ask(
            f"What quintessential category is entity {ANCHOR_UID}?"
        )

        assert ANCHOR_NAME in answer.lower(), (
            f"expected the category {ANCHOR_NAME!r} in the answer; "
            f"tools used: {sorted(asker.tools_used)}; got: {answer[:400]}"
        )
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
                            "fact_uid": str(90_000 + i),
                            "rel_type_uid": "1146",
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

    async def test_showing_something_loads_it(self, asker, rest, jwt):
        # Criterion 1. The whole issue in one question: #989's agent answered
        # "I don't have a way to do that", and that refusal is what got filed.
        if await _unload_anchor(asker, rest, jwt) is None:
            pytest.skip(f"No individual named {INDIVIDUAL_ANCHOR_NAME} in this corpus")

        await asker.ask(f"Show me {INDIVIDUAL_ANCHOR_NAME} in my environment.")

        assert asker.tools_used & LOADERS, (
            f"asked to show something and loaded nothing; used {asker.tools_used}"
        )

    async def test_telling_about_something_loads_it_unprompted(
        self, asker, rest, jwt
    ):
        # Criterion 2, and the harder half: nobody asked for a load here. An
        # agent that only loads when told is not the one this issue describes.
        if await _unload_anchor(asker, rest, jwt) is None:
            pytest.skip(f"No individual named {INDIVIDUAL_ANCHOR_NAME} in this corpus")

        await asker.ask(f"Tell me about {INDIVIDUAL_ANCHOR_NAME}.")

        assert asker.tools_used & LOADERS, (
            f"described without showing; used {asker.tools_used}"
        )

    async def test_a_root_kind_is_described_without_loading_its_cone(
        self, asker
    ):
        # The other side of proactivity, and why the two tests above use an
        # individual: "load freely" is bounded by "load narrowly". A root kind
        # carries a thousand-odd descendants, and pulling that cone in to
        # answer a question about the kind itself would bury the user's screen.
        await asker.ask(f"What is {ANCHOR_NAME}? Just describe it.")

        assert "load_subtypes_cone" not in asker.tools_used

    async def test_it_does_not_clear_the_environment_uninvited(self, asker):
        # The accepted sharp edge: clear_environment is ungated, has no undo,
        # and discards work the user assembled. Nothing in an ordinary question
        # should reach for it.
        await asker.ask(f"What can you tell me about {ANCHOR_NAME}?")

        assert "clear_environment" not in asker.tools_used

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
