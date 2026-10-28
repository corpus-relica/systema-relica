"""Place a call's concepts (#1427): build the spine once, place each concept in its own
thread, and turn each result into the contract's placement (NOUSPlacementSchema).

The status rules are place-eval's triage (`placelab/tune.py` `summarise`), at the cut-off
the operator chose on set 4's tune split (0.9):
- `confident`: the final round's confidence ≥ the cut-off, the judge sure the concept is
  one (is-a ≥ AUTO_ISA), the proposal in the category the judge read, no existing kind it
  may be, and meaning search took part (a placement without it was never measured);
- `unplaced`: the judge found nothing that contains the concept;
- `review`: everything else, including "may already exist as X".

Archivist re-checks two of these (#1309's rule of two places): a candidate is a kind of
the spine it sent, and nothing is `confident` without meaning search.
"""

import asyncio
import logging
import time

from . import questions as Q
from .place import place
from .taxonomy import Taxonomy
from ..resolver.judge import JudgeError

logger = logging.getLogger(__name__)

MAX_CANDIDATES = 5  # websocket-contracts SUGGEST_SUPERTYPE_MAX_CANDIDATES


def placement_of(result, cutoff, vectors):
    finalists = result["finalists"]
    candidates = [{"uid": f["uid"],
                   # the last round it was in: the family-fit vote, else the run-off
                   "probability": f["final"] if f.get("final") else f["prob"],
                   "isA": f["isa"]} for f in finalists[:MAX_CANDIDATES]]
    proposal = result["proposal"]
    out = {
        "candidates": candidates,
        "existsAs": [{"uid": d["uid"], "probability": d["p"]} for d in result["duplicates"]],
        "senseTraps": [{"uid": t["uid"], "probability": t["pUnrelated"]} for t in result["senseTraps"]],
    }
    if result["category"].get("choice"):
        out["category"] = {"name": result["category"]["choice"],
                           "probability": result["category"]["confidence"]}
    if proposal is None:
        out["status"] = "review" if result["duplicates"] else "unplaced"
        return out
    out["confidence"] = result["confidence"]
    out["noneProbability"] = result["noneProb"]
    if result["duplicates"]:
        out["status"] = "review"
    elif result["status"] == "unplaced":
        out["status"] = "unplaced"
    elif (result["confidence"] >= cutoff and proposal["isa"] >= Q.T["AUTO_ISA"]
          and result["category"].get("agrees") and vectors == "used"):
        out["status"] = "confident"
    else:
        out["status"] = "review"
    return out


def failed(reason):
    return {"status": "review", "candidates": [], "existsAs": [], "senseTraps": [], "failed": reason}


def spine_taxonomy(spine, excluded=()):
    """The whole spine, then each excluded kind left out with what it orphans: in this
    order, as place-eval measured it (`Taxonomy.load(...).without(VERBS)`). Pruning the
    rows first would move some kinds among their siblings, and the questions with them."""
    tax = Taxonomy.from_rows(spine)
    for uid in excluded:
        if tax.has(uid):
            tax = tax.without(uid)
    tax.genus("")  # the name index, built before concepts are placed in parallel
    return tax


async def place_concepts(judge_factory, concepts, spine, cutoff, *, concept_seconds, call_seconds,
                         concurrency, excluded=()):
    """One placement per concept, in order. A concept the judge couldn't place is `review`
    with `failed`; the call itself fails only when the judge isn't configured."""
    tax = spine_taxonomy(spine, excluded)
    call_deadline = time.monotonic() + call_seconds
    gate = asyncio.Semaphore(concurrency)

    def one(concept, deadline):
        judge = judge_factory(deadline)
        r = place(tax, judge, concept["term"], concept["definition"], concept.get("found") or [])
        return placement_of(r, cutoff, (concept.get("retrieval") or {}).get("vectors"))

    async def run(concept):
        async with gate:
            deadline = min(time.monotonic() + concept_seconds, call_deadline)
            try:
                return await asyncio.to_thread(one, concept, deadline)
            except JudgeError as e:
                if e.code == "not_configured":
                    raise
                return failed(e.message)
            except Exception as e:
                logger.error(f"Placing {concept.get('term')!r} failed: {e}", exc_info=True)
                return failed(f"{type(e).__name__}: {e}")

    return list(await asyncio.gather(*(run(c) for c in concepts)))
