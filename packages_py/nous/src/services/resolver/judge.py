"""Decision models behind one interface: pick one of these options, with probabilities."""

import json
import os
from dataclasses import dataclass
from typing import Dict, List, Protocol, Tuple

import httpx

from ... import config


class JudgeError(Exception):
    """With the contract's code: `not_configured`, `invalid` or `provider_error`."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class Decision:
    choice: str
    probabilities: Dict[str, float]
    confidence: float


class Judge(Protocol):
    model: str

    async def choose(self, state: str, instructions: str, options: List[Tuple[str, str]]) -> Decision:
        """One option's key, with a probability per key."""


async def _post(url: str, key: str, body: dict) -> dict:
    try:
        async with httpx.AsyncClient(timeout=config.JUDGE_TIMEOUT_SECONDS) as client:
            r = await client.post(url, json=body, headers={"authorization": f"Bearer {key}"})
    except httpx.HTTPError as e:
        raise JudgeError("provider_error", f"{type(e).__name__}: {e}") from None
    if r.status_code >= 300:
        raise JudgeError("provider_error", f"HTTP {r.status_code}: {r.text[:300]}")
    try:
        return r.json()
    except json.JSONDecodeError:
        raise JudgeError("provider_error", "The judge's answer wasn't JSON") from None


class Jev:
    """TypeSafe's Jev through its own API (POST /v1/systemone), as the lab measured it.
    The version is pinned in config: cut-offs are tuned per version."""

    url = "https://api.typesafe.ai/v1/systemone"

    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def choose(self, state, instructions, options):
        body = {
            "model": self.model,
            "state": state,
            "questions": {"q": {"type": "choice", "instructions": instructions, "criteria": dict(options)}},
        }
        answer = (await _post(self.url, self.api_key, body)).get("answers", {}).get("q")
        if not isinstance(answer, dict) or "probabilities" not in answer:
            raise JudgeError("provider_error", "Jev answered no choice")
        return Decision(answer.get("choice"), answer["probabilities"], answer.get("confidence", 0.0))


class Luna:
    """OpenAI's Decisions API (POST /v1/decisions, gpt-6-luna), the lab's comparison."""

    url = "https://api.openai.com/v1/decisions"

    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def choose(self, state, instructions, options):
        body = {
            "model": self.model,
            "input": [{"type": "message", "role": "user", "content": [{"type": "input_text", "text": state}]}],
            "questions": [
                {
                    "type": "choice",
                    "name": "q",
                    "instructions": instructions,
                    "choices": [{"value": k, "description": d} for k, d in options],
                }
            ],
        }
        answers = (await _post(self.url, self.api_key, body)).get("answers") or []
        answer = answers[0] if answers else None
        if not isinstance(answer, dict) or answer.get("type") == "refusal" or "probabilities" not in answer:
            raise JudgeError("provider_error", "The Decisions API answered no choice")
        probs = {p["value"]: p["probability"] for p in answer["probabilities"]}
        return Decision(answer.get("choice"), probs, answer.get("confidence", 0.0))


def build_judge() -> Judge:
    """The configured judge, or JudgeError("not_configured")."""
    provider = config.JUDGE_PROVIDER
    if provider == "typesafe":
        key = os.getenv("TYPESAFE_API_KEY")
        if not key:
            raise JudgeError("not_configured", "TYPESAFE_API_KEY is not set for NOUS")
        return Jev(key, config.JUDGE_MODEL)
    if provider == "openai":
        key = os.getenv("OPENAI_API_KEY")
        if not key:
            raise JudgeError("not_configured", "OPENAI_API_KEY is not set for NOUS")
        return Luna(key, config.JUDGE_MODEL)
    raise JudgeError("not_configured", f"unknown JUDGE_PROVIDER {provider!r}")
