"""Judging resolve's mentions: the question, and the verdict rules.

One choice per mention over its candidates' cards and "a new thing" (the lab's
best variant: the two-step "is any of these it?" made Jev worse). The verdict:
- matched: a candidate's probability >= the cut-off;
- probably-new: "a new thing" >= the cut-off, never when meaning search was
  unavailable (a candidate may have been missed);
- ambiguous: anything else, and any item the judge couldn't answer.
`calibrated` is false by default (config.CALIBRATED_JUDGES is empty): #1310 measured
jev-1.13.0 at 0.75 on held-out cases on the Gellish 2012 library, and it is
not measured on the Gellish 2020 library (#23); #49 re-measures.
"""

import asyncio
import logging
from typing import Any, Dict, List

from ... import config
from .cards import candidate_text, mention_text
from .judge import Judge, JudgeError

logger = logging.getLogger(__name__)

NEW = "a new thing"
NEW_TEXT = "None of the candidates is the thing the mention means: it is not in the graph yet."
INSTRUCTIONS = (
    "The mention comes from a document. Which of the options is the very thing the mention "
    "refers to: the same individual (or kind, value or relation), not just a similar one or one "
    "with the same name? Judge by the context: what the document says about it and the things "
    "it is connected to, against each candidate's facts. Choose \"a new thing\" if none of the "
    "candidates is it."
)
# Mentions judged at once.
CONCURRENCY = 8


def verdict_of(probabilities: Dict[str, float], keys: Dict[str, int], cutoff: float, vectors: str) -> Dict[str, Any]:
    by_uid = [{"uid": keys[k], "probability": p} for k, p in probabilities.items() if k in keys]
    if NEW in probabilities:
        by_uid.append({"uid": None, "probability": probabilities[NEW]})
    out: Dict[str, Any] = {"probabilities": by_uid, "verdict": "ambiguous"}
    if not probabilities:
        return out
    best = max(probabilities, key=probabilities.get)
    p = probabilities[best]
    if p < cutoff:
        return out
    if best == NEW:
        if vectors != "unavailable":
            out.update(verdict="probably-new", probability=p)
        return out
    if best in keys:  # a judge may only pick from the list it was given
        out.update(verdict="matched", uid=keys[best], probability=p)
    return out


async def judge_item(judge: Judge, item: Dict[str, Any], cutoff: float) -> Dict[str, Any]:
    cards = item.get("candidates") or []
    vectors = (item.get("retrieval") or {}).get("vectors", "skipped")
    if not cards:
        # Nothing in the graph looks like it: new, unless meaning search couldn't look.
        if vectors == "unavailable":
            return {"verdict": "ambiguous", "probabilities": []}
        return {"verdict": "probably-new", "probability": 1.0, "probabilities": [{"uid": None, "probability": 1.0}]}
    keys = {f"candidate {i + 1}": card["uid"] for i, card in enumerate(cards)}
    options = [(k, candidate_text(card)) for k, card in zip(keys, cards)] + [(NEW, NEW_TEXT)]
    decision = await asyncio.wait_for(
        judge.choose(mention_text(item.get("mention") or {}), INSTRUCTIONS, options),
        timeout=config.JUDGE_TIMEOUT_SECONDS,
    )
    return verdict_of(decision.probabilities, keys, cutoff, vectors)


async def judge_items(judge: Judge, items: List[Dict[str, Any]], cutoff: float) -> List[Dict[str, Any]]:
    """One judgement per item, in order. An item the judge can't answer is
    `ambiguous` with `failed`; when every one fails, the failure is raised."""
    gate = asyncio.Semaphore(CONCURRENCY)
    errors: List[JudgeError] = []

    async def one(item):
        async with gate:
            try:
                return await judge_item(judge, item, cutoff)
            except JudgeError as e:
                errors.append(e)
                return {"verdict": "ambiguous", "probabilities": [], "failed": e.message}
            except asyncio.TimeoutError:
                e = JudgeError("provider_error", f"The judge took longer than {config.JUDGE_TIMEOUT_SECONDS}s")
                errors.append(e)
                return {"verdict": "ambiguous", "probabilities": [], "failed": e.message}

    judgements = await asyncio.gather(*(one(item) for item in items))
    asked = sum(1 for i in items if i.get("candidates"))
    if asked and len(errors) == asked:
        raise errors[0]
    for e in errors:
        logger.warning(f"Judge failed on one mention ({e.code}): {e.message}")
    return list(judgements)
