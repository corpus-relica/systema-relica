"""EVERY question wording and EVERY threshold of the placer (#1427), copied verbatim from
ctx `place-eval/placelab/questions.py` (#1426), itself the placement lab's
`src/questions.ts`: this is the file to argue with. Dicts are built in the lab's key
order, so a question's JSON is the lab's byte for byte.

A change here changes what was measured: re-run place-eval (its tune split, and a new
hold-out) before a setting goes into config.CALIBRATED_PLACEMENTS. #1427's measurement
(jev-1.13.0 at 0.9, set 4) was on the Gellish 2012 library; it is
not measured on the Gellish 2020 library (#23), so nothing is calibrated until #49.

Conventions from jev-1.13's documented jagged edges: names, never UIDs, in anything the
model sees; one hop per question (lineage is pre-resolved and handed over as text);
Choice is relative, Noul absolute, so never carry a threshold from one to the other.
"""
T = {
    "BEAM": 3,
    "STEP_MIN_PROB": 0.08,
    "ISA_MIN": 0.6,
    "ISA_MIN_FAR": 0.3,
    "UP_LEVELS": 4,
    "UP_MIN": 0.3,
    "UP_KEEP": 8,
    "UP_DESCEND": 3,
    "UP_CHUNK": 60,
    "NOUL_ALL_MAX": 40,
    "CHUNK": 120,
    "RETRIEVE_K": 24,
    "CATEGORY_ALSO": 0.25,
    "SEED_MIN": 0.5,
    "DUPLICATE_MIN": 0.6,
    "SIBLING_MIN": 0.4,
    "SIBLING_PARENTS": 10,
    "MAX_SEEDS": 4,
    "FINAL_SHORTLIST": 4,
    "FINAL_SUBTYPES": 12,
    "ESCALATE_OPTIONS": 6,
    "AUTO_CONFIDENCE": 0.8,
    "AUTO_ISA": 0.8,
    "MAX_DEPTH": 24,
}

NONE = "(none of these)"
NONE_OF_THOSE = "none of those"
RELATIONS = ("same", "broader", "narrower", "related", "unrelated")


def state_of(term, definition, found_in=None):
    """What every question is asked about. `found_in` (#1426 T6, a variant) adds the lines the
    concept was found in; without it the state is the lab's, byte for byte."""
    kind = {"term": term, "definition": definition}
    if found_in:
        kind["found_in"] = list(found_in)
    return {"new_kind": kind}


def describe(tax, k, with_lineage=False):
    subs = [c["name"] for c in tax.children_of(k["uid"])[:6]]
    defs = [d for d in k["defs"] if tax.has(d["parent"])]
    out = {}
    if len(defs) == 1:
        out["definition"] = defs[0]["text"]
    elif defs:
        out["definitions"] = {f"as a kind of {tax.get(d['parent'])['name']}": d["text"] for d in defs}
    else:
        out["definition"] = None
    if with_lineage:
        out["direct_supertypes"] = [tax.get(p)["name"] for p in k["parents"] if tax.has(p)]
        lin = tax.lineage(k["uid"])
        out["broader_kinds"] = list(reversed(lin[-5:-2] if len(lin) > 2 else []))
    if subs:
        out["example_subtypes"] = subs
    return out


category_question = {
    "type": "choice",
    "instructions": {
        "question": "Which fundamental category does `new_kind` belong to?",
        "focus": "Judge what the thing IS according to `new_kind.definition`, not what it is used for.",
    },
    "criteria": {
        "physical object": "A material thing that occupies space: equipment, a substance, a person, an organization, a place",
        "role": "A part played by something within a relation or activity: customer, owner, performer, cause",
        "information": "Content that can be communicated or recorded: a document, statement, requirement, identifier, data set",
        "aspect": "A characteristic possessed by something: a property, quality, quantity, shape, colour, priority",
        "occurrence": "Something that happens over time: an activity, process, event, act",
        "state": "A condition something is in for a period: open, broken, frozen, asleep",
        "relation": "A connection between things: is part of, is located in, is owned by",
        NONE_OF_THOSE: "`new_kind` does not fit any of the listed categories",
    },
}


def step_question(tax, current, options):
    return {
        "type": "choice",
        "instructions": {
            "current_kind": {"name": current["name"], **describe(tax, current)},
            "question": "`new_kind` is a kind of `current_kind`. Each option is an existing, narrower subtype of `current_kind`. Which option is `new_kind` also a kind of?",
            "focus": f"Every `new_kind` must be an instance of the chosen option. Choose \"{NONE}\" if no option is broad enough to contain every `new_kind`.",
        },
        "criteria": {**options, NONE: f"`new_kind` is not a kind of any listed option; it is a direct subtype of {current['name']}"},
    }


def isa_question(tax, candidate):
    return {
        "type": "noul",
        "instructions": {
            "candidate": {"name": candidate["name"], **describe(tax, candidate, True)},
            "question": "Is every `new_kind` necessarily also a `candidate`?",
        },
        "criteria": {
            "true": "`candidate` is a broader concept in the same sense: anything matching `new_kind.definition` also matches the candidate's definition",
            "false": "`candidate` is narrower than `new_kind`, merely related to it, or the same word used in a different sense or domain",
        },
    }


def relation_question(tax, candidate):
    return {
        "type": "choice",
        "instructions": {
            "candidate": {"name": candidate["name"], **describe(tax, candidate, True)},
            "question": "How does the existing kind `candidate` relate to `new_kind`?",
            "focus": "Compare the definitions, `candidate.direct_supertypes` and `candidate.broader_kinds`, not just the names. The same word can name different concepts.",
        },
        "criteria": {
            "same": "`candidate` and `new_kind` are one and the same concept; `new_kind` would duplicate it",
            "broader": "`candidate` is a more general concept: every `new_kind` is a `candidate`",
            "narrower": "`candidate` is a more specific concept: every `candidate` is a `new_kind`",
            "related": "Same subject area, but neither contains the other: a sibling, a part, a role, or an associated activity",
            "unrelated": "A different subject area, or the same word used in a different sense",
        },
    }


def runoff_question(options):
    return {
        "type": "choice",
        "instructions": {
            "question": "Which option is the most specific existing kind such that every `new_kind` is an instance of it?",
            "focus": "Prefer the narrowest option that still contains every `new_kind`. Use `direct_supertypes` and `broader_kinds` to tell apart options that share a name.",
        },
        "criteria": {**options, NONE: "None of the options contains every `new_kind`"},
    }


def family_fit_question(options):
    return {
        "type": "choice",
        "instructions": {
            "question": "`new_kind` will be added as a direct subtype of one option, becoming a sibling of that option's `existing_subtypes`. Under which option does `new_kind` belong?",
            "focus": "Every `new_kind` must be an instance of the chosen option. `new_kind` should be at the same level of detail as the option's `existing_subtypes`: not a kind of one of them, and not broader than them. An option whose name is just a near-synonym or sibling of `new_kind` is wrong.",
        },
        "criteria": {**options, NONE: "`new_kind` does not belong as a direct subtype of any option"},
    }


def describe_family(tax, k):
    kids = tax.children_of(k["uid"])
    peers = []
    for p in k["parents"]:
        if tax.has(p):
            for c in tax.children_of(p):
                if c["uid"] != k["uid"] and c["name"] not in peers:
                    peers.append(c["name"])
    out = describe(tax, k, True)
    out.pop("example_subtypes", None)  # the lab sets it undefined, which JSON drops
    out["existing_subtypes"] = ([c["name"] for c in kids[:T["FINAL_SUBTYPES"]]] if kids
                                else "(none yet: `new_kind` would be its first subtype)")
    if not kids:
        out["kinds_at_the_same_level_as_this_option"] = peers[:8]
    return out
