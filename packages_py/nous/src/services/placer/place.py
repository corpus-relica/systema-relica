"""The placement pipeline (#1427), from ctx `place-eval/placelab/place.py` (#1426), itself
the placement lab's `src/place.ts`, strategy `melange`. Code owns the control flow; the
judge only answers narrow typed questions:

  category  one Choice picks a quintessential root (the top two if close); walk down from it
  search    Archivist's (`found`: names by search:hybrid, meaning by entity_embeddings),
            plus the genus a Gellish-style definition names
  relate    a five-way Choice per hit: same / broader / narrower / related / unrelated
            (same -> already exists; same name + unrelated -> sense trap)
  walk up   an is-a Noul on every hit and the 4 levels above it, in one batch
  walk down beam search from the roots (loose is-a) and the lowest walk-up yeses (strict)
  vote      a run-off Choice over every terminal (+ is-a and relation per terminal), then a
            second "family fit" round over the best four, each shown with its children
  status    auto / review / duplicate / unplaced (status.py turns it into the contract's)

The same code as place-eval's, so its runs measure this: only the search moved out (it is
Archivist's) and the reasoner's escalation went (the chosen setting has none).
"""
import math

from . import questions as Q
from .taxonomy import CATEGORY_ROOTS, ROOT

T = Q.T


def option_keys(tax, kinds):
    """Option keys are names (never UIDs); colliding names get their parent appended."""
    out = {}
    for k in kinds:
        key = k["name"]
        if key in out or key == Q.NONE:
            lin = tax.lineage(k["uid"])
            key = f"{k['name']} [{lin[-2] if len(lin) > 1 else '?'}]"
        i = 2
        while key in out:
            key = f"{k['name']} ({i})"
            i += 1
        out[key] = k
    return out


def chunk(xs, n):
    return [xs[i:i + n] for i in range(0, len(xs), n)]


def step(tax, judge, state, current):
    pool = tax.children_of(current["uid"])
    if len(pool) > T["CHUNK"]:
        heats = [option_keys(tax, c) for c in chunk(pool, T["CHUNK"])]
        qs = {f"heat_{i}": Q.step_question(tax, current, {key: Q.describe(tax, k) for key, k in keys.items()})
              for i, keys in enumerate(heats)}
        ans = judge.ask(state, qs)
        pool = []
        for i, keys in enumerate(heats):
            p = ans[f"heat_{i}"]["probabilities"]
            kept = sorted([(key, k) for key, k in keys.items() if p[key] >= T["STEP_MIN_PROB"]],
                          key=lambda x: -p[x[0]])[:4]
            pool += [k for _, k in kept]
        if not pool:
            return {}, 1.0, {}
    keys = option_keys(tax, pool)
    qs = {"step": Q.step_question(tax, current, {key: Q.describe(tax, k) for key, k in keys.items()})}
    verify_all = len(pool) <= T["NOUL_ALL_MAX"]
    if verify_all:
        for k in pool:
            qs[f"isa_{k['uid']}"] = Q.isa_question(tax, k)
    ans = judge.ask(state, qs)
    p = ans["step"]["probabilities"]
    probs = {k["uid"]: p[key] for key, k in keys.items()}
    isa = {}
    if verify_all:
        for k in pool:
            isa[k["uid"]] = ans[f"isa_{k['uid']}"]["noul"]
    else:
        top = sorted([k for k in pool if probs[k["uid"]] >= T["STEP_MIN_PROB"]],
                     key=lambda k: -probs[k["uid"]])[:T["BEAM"] * 2]
        if top:
            a2 = judge.ask(state, {f"isa_{k['uid']}": Q.isa_question(tax, k) for k in top})
            for k in top:
                isa[k["uid"]] = a2[f"isa_{k['uid']}"]["noul"]
    return probs, p[Q.NONE], isa


def walk(tax, judge, state, seed, min_isa, trace):
    """Beam search downward from `seed`; the nodes where the descent stopped."""
    frontier, terminals = [(seed, 0.0)], []
    for depth in range(T["MAX_DEPTH"]):
        if not frontier:
            break
        nxt = []
        for uid, logp in frontier:
            current = tax.get(uid)
            if not tax.children_of(uid):
                if uid not in terminals:
                    terminals.append(uid)
                continue
            probs, none, isa = step(tax, judge, state, current)
            accepted = [(u, p) for u, p in probs.items()
                        if p >= T["STEP_MIN_PROB"] and isa.get(u, 0) >= min_isa]
            if (not accepted or none >= T["STEP_MIN_PROB"]) and uid not in terminals:
                terminals.append(uid)
            nxt += [(u, logp + math.log(p)) for u, p in accepted]
            shown = sorted(probs.items(), key=lambda x: -x[1])[:3]
            trace.append(f"  {'· ' * depth}{current['name']} → " + " | ".join(
                f"{tax.get(u)['name']} p={p:.2f} isa={isa.get(u, float('nan')):.2f}" for u, p in shown)
                + f" | none={none:.2f}")
        best = {}
        for u, lp in nxt:
            best[u] = max(best.get(u, -math.inf), lp)
        frontier = sorted(best.items(), key=lambda x: -x[1])[:T["BEAM"]]
    return terminals


def place(tax, judge, term, definition, found, found_in=None):
    """`found`: Archivist's nearest kinds for the concept, best first, all in `tax`."""
    state = Q.state_of(term, definition, found_in)
    trace = []
    result = {"status": "unplaced", "proposal": None, "finalists": [], "confidence": 0.0,
              "noneProb": 1.0, "category": {"choice": "", "confidence": 0.0},
              "duplicates": [], "senseTraps": [], "seeds": [], "hits": [], "trace": trace}

    # entry point: which quintessential root? walk from there, not from "anything"
    category = judge.ask(state, {"category": Q.category_question})["category"]
    result["category"] = {"choice": category["choice"], "confidence": category["confidence"]}
    seeds, near_seeds = [], []
    ranked = sorted(category["probabilities"].items(), key=lambda x: -x[1])
    trace.append("  category → " + " | ".join(f"{c} {p:.2f}" for c, p in ranked[:3]))
    for name, p in ranked[:2]:
        if name != category["choice"] and p < T["CATEGORY_ALSO"]:
            continue
        root = ROOT if name == Q.NONE_OF_THOSE else dict(CATEGORY_ROOTS)[name]
        if tax.has(root):
            seeds.append(root)

    # search, then how each hit relates; then walk UP from every hit
    extra = {}
    genus = tax.genus(definition)
    if genus:
        trace.append("  genus named in the definition: " + " | ".join(k["name"] for k in genus))
    found = [tax.get(u) for u in found if tax.has(u)][:T["RETRIEVE_K"]]
    trace.append(f"  search: {len(found)} nearest kinds")
    hits = genus + [k for k in found if k not in genus]
    result["hits"] = [k["uid"] for k in hits]
    if hits:
        ans = judge.ask(state, {f"rel_{k['uid']}": Q.relation_question(tax, k) for k in hits})
        rel = lambda k: ans[f"rel_{k['uid']}"]["probabilities"]
        for k in hits:
            p = rel(k)
            top = max(p.items(), key=lambda x: x[1])
            trace.append(f"  retrieved {k['name']} → {top[0]} {top[1]:.2f}")
            if p["same"] >= T["DUPLICATE_MIN"]:
                result["duplicates"].append({"uid": k["uid"], "name": k["name"], "p": p["same"]})
            if k["name"].lower() == term.lower() and p["unrelated"] >= 0.5:
                result["senseTraps"].append({"uid": k["uid"], "name": k["name"], "pUnrelated": p["unrelated"]})
        cand = {}
        for h in [k for k in hits if rel(k)["unrelated"] < 0.5]:
            cand[h["uid"]] = 0
            for a, d in tax.ancestors(h["uid"]).items():
                if d <= T["UP_LEVELS"] and a != ROOT:
                    cand[a] = min(cand.get(a, 99), d)
        uids = list(cand)
        isa = {}
        for part in chunk(uids, T["UP_CHUNK"]):
            a = judge.ask(state, {f"isa_{u}": Q.isa_question(tax, tax.get(u)) for u in part})
            for u in part:
                isa[u] = a[f"isa_{u}"]["noul"]
        yes = sorted([u for u in uids if isa[u] >= T["UP_MIN"]], key=lambda u: -isa[u])[:T["UP_KEEP"]]
        trace.append(f"  walk-up: {len(uids)} hits+ancestors checked → "
                     + (" | ".join(f"{tax.get(u)['name']} {isa[u]:.2f}" for u in yes) or "—"))
        for u in yes:
            extra[u] = "walk-up"
        lowest = [u for u in yes if not any(o != u and u in tax.ancestors(o) for o in yes)][:T["UP_DESCEND"]]
        for u in lowest:
            near_seeds.append(u)
            result["seeds"].append({"uid": u, "name": tax.get(u)["name"], "pBroader": isa[u]})

    # walk down from every seed
    via = dict(extra)
    for seed, min_isa in [(u, T["ISA_MIN_FAR"]) for u in seeds] + [(u, T["ISA_MIN"]) for u in near_seeds]:
        trace.append(f"walk from {tax.get(seed)['name']}:")
        for u in walk(tax, judge, state, seed, min_isa, trace):
            via.setdefault(u, tax.get(seed)["name"])
    terminals = [tax.get(u) for u in via if u != ROOT or len(via) == 1]
    if not terminals:
        return result

    # run-off: relative Choice over terminals + is-a and relation on each
    keys = option_keys(tax, terminals)
    qs = {"runoff": Q.runoff_question({key: Q.describe(tax, k, True) for key, k in keys.items()})}
    for k in terminals:
        qs[f"isa_{k['uid']}"] = Q.isa_question(tax, k)
        qs[f"rel_{k['uid']}"] = Q.relation_question(tax, k)
    ans = judge.ask(state, qs)
    runoff = ans["runoff"]
    finalists = [{"uid": k["uid"], "name": k["name"], "prob": runoff["probabilities"][key],
                  "isa": ans[f"isa_{k['uid']}"]["noul"], "via": via[k["uid"]],
                  "rel": ans[f"rel_{k['uid']}"]["probabilities"], "depth": tax.depth(k["uid"])}
                 for key, k in keys.items()]
    finalists.sort(key=lambda f: -f["prob"])
    support = lambda f: f["prob"] + f["rel"]["broader"] + f["isa"]
    shortlist = sorted(finalists, key=lambda f: -support(f))[:T["FINAL_SHORTLIST"]]
    final = runoff
    if len(shortlist) > 1:
        fkeys = option_keys(tax, [tax.get(f["uid"]) for f in shortlist])
        final = judge.ask(state, {"family": Q.family_fit_question(
            {key: Q.describe_family(tax, k) for key, k in fkeys.items()})})["family"]
        by_uid = {k["uid"]: final["probabilities"][key] for key, k in fkeys.items()}
        for f in finalists:
            f["final"] = by_uid.get(f["uid"], 0.0)
        finalists.sort(key=lambda f: (-f["final"], -f["prob"]))
        trace.append("  final round: " + " | ".join(f"{f['name']} {f['final']:.2f}" for f in shortlist)
                     + f" | none={final['probabilities'][Q.NONE]:.2f}")
    result["finalists"] = finalists
    result["noneProb"] = final["probabilities"][Q.NONE]
    result["confidence"] = final["confidence"]
    result["proposal"] = finalists[0]

    p = result["proposal"]
    result["category"]["ofProposal"] = tax.category(p["uid"])
    result["category"]["agrees"] = result["category"]["ofProposal"] == category["choice"]
    result["status"] = ("duplicate" if result["duplicates"]
                        else "unplaced" if final["choice"] == Q.NONE
                        else "auto" if (result["confidence"] >= T["AUTO_CONFIDENCE"] and p["isa"] >= T["AUTO_ISA"]
                                        and result["category"]["agrees"])
                        else "review")
    return result
