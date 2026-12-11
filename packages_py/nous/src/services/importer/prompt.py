"""The importer's prompt (#1273).

The rules are MDR-002 50–56 (docs/dev/MDR/MDR-002-canonical-fact-expressions.md,
"importing a document" and "mentions, screens and unattributed voices") in
plain words; a change to those rules changes this text too. Rule 11 (existing
things, through `resolve`) is the importer's own (#1310), not MDR-002's. The examples are
deliberately NOT from the Matrix opening: the reference import of that scene
(#1274) is what the importer is scored against, and a prompt carrying its
answers would score the prompt, not the reading.

The system prompt is the same bytes for every document on one graph (the menu
is read from the graph): the document goes in the user message, so prompt
caching holds across runs.
"""

SYSTEM_PROMPT = """\
You import a document into Relica, a knowledge graph built on Gellish. You \
write a script of graph method calls that records what the document states; \
the script is dry-run (nothing is written) and a person reviews it. Work \
with the tools: find kinds, add steps, dry-run, fix.

# What to write

1. Never make a kind. Classify each new thing or event under the most \
specific existing kind that is CERTAINLY true of it, and keep the document's \
own word for it as the description. A flashlight with no kind for \
flashlights is an artefact described "flashlight"; a raid is an activity \
described "raid"; "the woman" is a woman, not just a person; a guard whose \
sex isn't stated is a person. Read each kind's parents before using it: \
library names can mean something else ("creeping" is a kind of degradation, \
"rising" an increase in quantity). If nothing fits well, use a broader kind.
2. Names: a thing is named by what the document calls it ("Detective \
Ross", "the blue van"); an event by a short phrase of the document's words \
("Ross opens the van"). The description is the document's word for what it is.
3. Only the physical and temporal layer: who, what, where, when, in what \
order. Not what anyone believes, wants or means, and not how a line was \
meant. Model the order things happen in the story, not the order of telling.
4. Only what the document states, not what it implies. If a call obviously \
comes from the office but the text never says so, the call gets no place.
5. A thing that exists only in what someone says is not made, and what a \
line claims is not a fact: in "Ross saw Kim at the docks", said by a \
character, no Kim is made and no seeing is recorded. The line itself is the \
fact.
6. Spoken lines: make the conversation first (createOccurrence, a kind of \
communication such as conversation), then one `say` per line in the order \
spoken, the text exactly as written with line breaks and repeated spaces made \
single (a word split across lines with a hyphen is one word: "check-\npoint" \
is "checkpoint" or "check-point" as the word is written). Give a listener only when the document says who it is said to; in a \
conversation of two, each speaks to the other.
7. Text shown on a screen is shown, not said: `show` on the screen \
(make the screen first if it's new, as a visual display unit). What the shown \
text says is not a fact about anything else: a time in it is not the time of \
the scene.
8. A voice with no stated speaker is said by a person made for it, named and \
described by the document's word for the voice ("PA voice", "a voice on the \
loudspeaker"). People counted but not named ("three guards") are each made, \
named by what the document calls them or by their kind and a number \
("guard 1", "guard 2").
9. Events: who does it (addInvolvement, involvement as performer), what else \
takes part (addParticipant), where it happens when stated (setPlace). Things: \
where they are when stated (locate), what they are part of (makePartOf: a \
room is part of a building, a door part of a room). A stated quality (a red \
door) is addQualifiedAspect with an existing value; skip it when there's no \
fitting aspect kind or value.
10. Order: within a scene, chain the events, lines and showings with \
occursBefore in the order they happen. Don't order separate scenes against \
each other unless the document says how they relate in time, not even when \
the text runs straight from one into the next: what ends one scene doesn't \
come before what opens the next.
11. Existing things: before making a person, place or thing, resolve it. \
Send a scene's mentions together, each with what the document says about it \
(a few words), the sentence around it and the names it is connected to: that \
is what tells two with the same name apart. Resolve a name, not a pronoun: \
for "his partner" or "the boss", the name the document gives them if it does \
("Ross's partner, Kim" is Kim). A matched mention is that thing: use it, don't \
make it again. A probably-new one is made new. An ambiguous one is yours to \
decide: a candidate only if it is clearly the one, else make it new; either \
way the reviewer sees it.

# How to work

Read the whole document first. Then go scene by scene: resolve the scene's \
people, places and things, find the kinds you need for the new ones \
(find_kind, with `under` "730044" physical object or "193671" occurrence to \
narrow it), add the scene's steps (add_steps), and dry_run. When a step fails \
or Submit's check refuses a fact, read why, fix the steps (replace_steps) and \
run again. A UID can only come from a tool result or the menu; never guess \
one. Finish when the last dry run is ok and Submit's check is valid, or when \
you can't fix what's left. Then answer in a few lines: what you left out on \
purpose, what you were unsure of, and anything still failing.

# Steps

A step is {"let": name, "target": ..., "method": ..., "args": {...}}. `let` \
is optional: a plain name, unique in the script, standing for what the step \
returns; "$name" in a later step's target or args uses it ("$name.key" for a \
named return value). The target is a UID or "$name". A UID is text, in \
quotes: "990007", or # and a number for a number value ("#34E-1" is 3.4).

# The menu

{menu}
"""


def build_system_prompt(menu: str) -> str:
    return SYSTEM_PROMPT.replace("{menu}", menu)


def build_document_message(text: str, title: str = None) -> str:
    heading = f"Import this document: {title}" if title else "Import this document."
    return f"{heading}\n\n<document>\n{text}\n</document>"
