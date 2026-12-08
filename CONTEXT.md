# Context — Ubiquitous Language

The project's shared vocabulary. Terms only — no implementation details, no specs,
no decisions. Decisions live in `docs/dev/ADR/`; operational lore lives in
`../systema-relica-public-ctx/PROJECT_LORE.md`.

Gellish and quintessential terminology (kind, individual, fact, aspect, occurrence,
role, state, relation) is the project's foundational language and is documented in
the Gellish sources rather than restated here. This file records terms whose meaning
is *specific to this system* and has been contested, sharpened, or confused in the past.

---

## Agents and integration surfaces

### NOUS
The package for **all** of the platform's AI work. Its best-known part is the in-house
conversational agent, which helps a person reason about the graph they are currently
looking at: it acts **as the signed-in user**, inheriting that user's identity and
collection scope, and it can see that user's environment. NOUS also hosts stateless AI
utilities that other services call directly, such as deriving embeddings for search
(ADR-026 "Scope Clarification", #954); those read no graph data and hold no scope.

Contrast [[MCP surface]]. The distinction is load-bearing: it decides whose scope a
question is answered in, and therefore what a given user is allowed to learn.

### Environment header
What is prepended to a NOUS turn describing the state of the user's [[environment]]:
selection, collection scope, and contents. Always present, because **deixis** — "what is
this?", "how does that relate?" — is the core interaction and is unanswerable without it.

Carries the environment's **full contents** at the start of a conversation and **literal
diffs** thereafter, with a resync available on demand. It is a working memory the agent
reads, not a summary it is told about. Contrast the earlier shape — a small header plus
bulk-by-tool, with diffs summarized — which treated the environment as the user's view
rather than the agent's workspace.

### Progress event
One structured record per tool call, emitted by NOUS during a turn and forwarded by
Portal to the asking client. Chosen over token streaming because a turn's wall-clock is
dominated by tool round-trips, so *which query ran* is more informative than characters
arriving. Its `summary` is always a **rendering**, never a raw result — a cone read is
thousands of facts.

### MCP surface
The externally-facing tool surface (`relica-mcp`), consumed by third-party agents such
as CLI coding assistants. It acts as a **configured account**, not as an interactive
user, and has no notion of a current environment or selection.

Contrast [[NOUS]]. "Align with the MCP surface" means *use it as a reference for what
a good tool surface looks like* — not *depend on it*.

### On-behalf-of
An in-platform service acting with the identity and collection scope of the user who
made the request, rather than with a shared service identity. Distinguished from a
**service account**, where every request is answered in one fixed scope regardless of
who asked.

---

## Working memory

### Environment
The set of facts a user currently has loaded, together with their current selection.
Owned by Aperture. It is what the person is *looking at* — distinct from the graph as
a whole, and distinct from [[collection scope]], which is what they are *allowed to*
look at.

### Environment diff
A description of how an [[environment]] changed between two points in a conversation —
what was loaded, unloaded, selected, renamed. **Literal**: the facts themselves, in the
distilled shape, not a count or a characterisation. An agent that is going to reason
over what it just loaded has to be able to read it.

Carries an [[origin]] distinguishing changes the agent made from changes the user made.

### Collection scope
The set of collections a given actor may read, expressed as `visibleCollections`.
Default-deny: an empty scope means *nothing is visible*, not *everything*. Distinct
from [[environment]] — scope is authorization, environment is attention.

### Environment management
Changing an [[environment]] — loading, unloading, selecting, clearing. Emphatically
**not** a [[write vocabulary]]: it alters one person's working set, not the shared
graph. Reversible, private to that user, invisible to everyone else, and already
available to them by hand.

Naming it separately is what makes it legitimate for an agent to do freely while graph
writes stay gated. The two are conflated only by the accident that both are "not reads".

### Origin
Which actor caused an [[environment]] change — the user or the agent. Present on the
change event so that a change can be attributed as it happens; not recorded against the
environment's contents afterwards, so nothing can later say who loaded a given fact.

---

## Authoring and writes

### Modelling session
A guided authoring flow owned by Clarity2, driven step by step against a
[[procedure]]: one person (or later an agent acting for them) defines one new concept,
defining what it needs along the way in child procedures. Nothing reaches the graph
until the session is **committed**; until then, its output is [[draft entity|drafts]]
and a preview. Aborting discards everything. A session belongs to the user who
started it (ADR-028).

The draft/commit split is the platform's existing human-approval gate for writes —
any agent-assisted authoring should reuse it rather than inventing a second one. An
agent's part is to propose ([[proposal]]); the person sets values and commits.

### Procedure
The steps for defining one kind of thing (a kind of physical object, aspect, role,
relation, occurrence). Its fields fill the #1106 modelling payload of that kind, and the
Modelling forms' writers turn the payload into facts: a procedure writes no facts of
its own (ADR-028). The unit a [[modelling session]] is started from.

### Draft entity
Something a [[modelling session]] is defining that is not in the graph yet: the
session's own subject, or a child procedure's new kind. Carries a provisional
(negative) identity that becomes a temporary UID in the commit batch and a real one
when Archivist writes it. Other drafts and the parent refer to it by that identity.

### Proposal
A value an agent suggests for a field of a [[modelling session]]'s current step, with
its confidence and reasons (#1170). It sets nothing: accepting it is the person's own
change, which records the proposal it came from.

### Write vocabulary
One of the distinct means by which knowledge enters the graph. The system has three,
and they are not interchangeable:

1. **Procedure-driven authoring** — via a [[modelling session]]; defining new
   *kinds*, written by the same writers as the Modelling forms.
2. **Method invocation** — executing a graph-borne method, which writes facts as a
   side effect of its definition.
3. **Direct API writes** — submitting facts or triples straight to the write surface.

Naming them separately matters because a human-approval story that covers only one of
them is not a human-approval story.

### Dry run
Executing a method and reporting the facts it *would* create or delete, without
persisting them. A read of a prospective write.
