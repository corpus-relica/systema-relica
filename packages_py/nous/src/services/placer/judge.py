"""Jev answering many typed questions about one state in ONE request (#1427), as
place-eval's `placelab/judge.py` does: the questions are independent and answered in
parallel, so asking about every candidate at once costs about as much as one.

Synchronous, because the pipeline is (place.py is place-eval's code); each concept runs in
its own thread. Nothing is cached: NOUS keeps nothing between calls. Each concept gets its
own judge, with a deadline and a budget of requests, so a slow judge or a runaway walk
ends that concept (it is then `review`) instead of the call.
"""

import json
import os
import time

import httpx

from ... import config
from ..resolver.judge import JudgeError


class PlacementJev:
    """TypeSafe's Jev through its own API (POST /v1/systemone), pinned in config."""

    url = "https://api.typesafe.ai/v1/systemone"

    def __init__(self, api_key: str, model: str, deadline: float, budget: int, client: httpx.Client = None):
        self.api_key = api_key
        self.model = model
        self.deadline = deadline  # time.monotonic() after which no request starts
        self.budget = budget
        self.requests = 0
        self.client = client

    def ask(self, state, questions):
        left = self.deadline - time.monotonic()
        if left <= 0.5:
            raise JudgeError("provider_error", "Placing this concept ran out of time")
        if self.requests >= self.budget:
            raise JudgeError("provider_error", f"Placing this concept took more than {self.budget} judge requests")
        self.requests += 1
        body = {"model": self.model, "state": state, "questions": questions}
        timeout = min(config.PLACEMENT_REQUEST_TIMEOUT_SECONDS, left)
        try:
            if self.client is not None:
                r = self.client.post(self.url, json=body, timeout=timeout, headers=self._headers())
            else:
                r = httpx.post(self.url, json=body, timeout=timeout, headers=self._headers())
        except httpx.HTTPError as e:
            raise JudgeError("provider_error", f"{type(e).__name__}: {e}") from None
        if r.status_code >= 300:
            raise JudgeError("provider_error", f"HTTP {r.status_code}: {r.text[:300]}")
        try:
            answers = r.json().get("answers")
        except json.JSONDecodeError:
            raise JudgeError("provider_error", "The judge's answer wasn't JSON") from None
        if not isinstance(answers, dict) or any(k not in answers for k in questions):
            raise JudgeError("provider_error", "Jev didn't answer every question")
        return answers

    def _headers(self):
        return {"authorization": f"Bearer {self.api_key}"}


def build_placement_judge_factory():
    """`(deadline, client) -> judge` for one concept, or JudgeError("not_configured")."""
    if config.PLACEMENT_PROVIDER != "typesafe":
        raise JudgeError("not_configured", f"unknown PLACEMENT_PROVIDER {config.PLACEMENT_PROVIDER!r}")
    key = os.getenv("TYPESAFE_API_KEY")
    if not key:
        raise JudgeError("not_configured", "TYPESAFE_API_KEY is not set for NOUS")
    model = config.PLACEMENT_MODEL

    def factory(deadline, client=None):
        return PlacementJev(key, model, deadline, config.PLACEMENT_MAX_REQUESTS, client)

    factory.model = model
    return factory
