# Context — Ubiquitous Language

The project's shared vocabulary. Terms only — no implementation details, no specs,
no decisions. Decisions live in `docs/dev/ADR/`; operational lore lives in
`../systema-relica-ctx/PROJECT_LORE.md`.

Gellish and quintessential terminology (kind, individual, fact, aspect, occurrence,
role, state, relation) is the project's foundational language and is documented in
the Gellish sources rather than restated here. This file records terms whose meaning
is *specific to this system* and has been contested, sharpened, or confused in the past.

---

## Agents and integration surfaces

### NOUS
The platform's in-house conversational agent. Conceptually **a component of Viewfinder**
rather than a standalone product — it exists to help a person reason about the graph
they are currently looking at. It acts **as the signed-in user**, inheriting that user's
identity and collection scope, and it can see that user's environment.

Contrast [[MCP surface]]. The distinction is load-bearing: it decides whose scope a
question is answered in, and therefore what a given user is allowed to learn.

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
A summarized description of how an [[environment]] changed between two points in a
conversation — what was loaded, unloaded, selected, renamed. Summarized by
construction: a cone load can add hundreds of facts, and the useful rendering is
"+312 facts (subtypes cone of 'physical object')", never the enumeration.

### Collection scope
The set of collections a given actor may read, expressed as `visibleCollections`.
Default-deny: an empty scope means *nothing is visible*, not *everything*. Distinct
from [[environment]] — scope is authorization, environment is attention.

---

## Authoring and writes

### Modelling session
A guided authoring flow owned by Clarity2, driven step by step against a
[[procedure]]. Nothing reaches the graph until the session is **committed**; until
then, its output is drafts. Aborting discards everything.

The draft/commit split is the platform's existing human-approval gate for writes —
any agent-assisted authoring should reuse it rather than inventing a second one.

### Procedure
A named, versioned specification of the steps required to author one kind of thing
(a kind of physical object, a kind of relation, a kind of role, and so on). The unit
a [[modelling session]] is instantiated from.

### Draft fact
A fact proposed inside a [[modelling session]] but not yet persisted. Carries a
provisional identity that is rewritten to a real one at commit.

### Write vocabulary
One of the distinct means by which knowledge enters the graph. The system has three,
and they are not interchangeable:

1. **Procedure-driven authoring** — via a [[modelling session]]; currently limited to
   defining new *kinds*.
2. **Method invocation** — executing a graph-borne method, which writes facts as a
   side effect of its definition.
3. **Direct API writes** — submitting facts or triples straight to the write surface.

Naming them separately matters because a human-approval story that covers only one of
them is not a human-approval story.

### Dry run
Executing a method and reporting the facts it *would* create or delete, without
persisting them. A read of a prospective write.
