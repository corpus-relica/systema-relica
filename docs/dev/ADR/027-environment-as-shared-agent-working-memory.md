# ADR-027: The Environment Is Shared Working Memory, Not a User-Owned View

**Date**: 2026-08-01
**Status**: Accepted — **implemented** by #995 (PR #1002, `41a7b0ee`). All eight
decisions shipped as written; three points where the implementation settled
something this document left open or under-specified are recorded in
*As implemented*, below.
**Context**: #989 shipped a read-only agent. Within three messages of first use, "can you load him into context?" hit a dead end that the read-only stance made permanent
**Decision**: Environment management (load, unload, select, clear) is a distinct category from a graph write, requires no approval, and the agent performs it proactively in the *same* environment the user is looking at — treating it as its working memory rather than as the user's view

## Context

ADR-026 established that NOUS reaches the graph exclusively through Portal, as the
asking user. #982 scoped the revival read-only, and #989's prompt states that flatly.
The first real conversation with the rebuilt agent went:

```
> can you tell me about Marc-Philippe
[answers correctly: UID 1000000081, family, possessions, occurrences]

> can you load him into context?
I don't have a way to do that... My tools are read-only.
```

The refusal was correct and well-handled. But "tell me about X" → "show me X" is the
obvious next move for a tool whose entire purpose is helping a person reason about the
graph in front of them.

### Why the category was conflated in the first place

#988 discovered that Portal's WebSocket surface has no general reads, and that the
actions which look like read substitutes (`LOAD_*`) actually **mutate** the user's
environment. The safe move then was to exclude the whole category and route tool calls
over REST specifically so that a *read* could never move the user's graph around. That
was right for #988. It was never meant to be permanent.

### The distinction that got lost

|                | Changes                      | Who observes it          | Approval |
| -------------- | ---------------------------- | ------------------------ | -------- |
| **Graph write** | The shared knowledge graph   | Everyone, permanently    | Yes — #992 is designing it |
| **Environment management** | One user's working set | Only that user, right now | No |

Loading a fact does not change what is true. It changes what is on screen — reversible,
invisible to everyone else, and something the user can already do by hand.

## Decision

### 1. The environment is the agent's working memory

`CONTEXT.md` files Environment under **Working memory**, and that is meant literally.
The agent is not a guest in a user-owned view that it should disturb as little as
possible; it works *in* the environment. Loading is how it thinks, not an intrusion on
the user.

Two things follow, and they are the load-bearing part of this ADR:

- **The agent is fully proactive.** It loads what it needs to reason about, without
  being asked. "Tell me about Marc-Philippe" may load him.
- **The agent prefers loading over reading.** Where a load equivalent exists, the agent
  loads rather than reads, so that the graph becomes a live picture of its reasoning.
  Reads remain for questions answerable without showing anything — "how many subtypes
  does X have?" should not load thousands of facts to produce one number.

### 2. One shared environment

The agent works in the environment the user is watching. It does not get a private
scratch environment.

Aperture supports multiple environments per user, so a private one was available. It was
rejected because the agent must track the user's environment regardless — deixis ("what
is this?") depends on the user's selection — so a private environment means tracking two,
roughly doubling the environment machinery, in exchange for hiding the agent's reasoning
from the person it is reasoning for.

The cost is real and accepted: the user's view churns as the agent works, and a
carefully assembled working set is no longer solely theirs.

### 3. No approval, for anything

Including `clear_environment`. Every operation here is reversible, private to one user,
and already available to them by hand. Requiring confirmation would make "show me X"
stop being a one-step interaction, which is the entire point.

`clear_environment` is the sharp edge — it discards a working set the user may have
spent real effort assembling, with no undo, and under full proactivity the agent may
reach for it on its own initiative. This is accepted rather than mitigated.

### 4. Whole contents up front, literal diffs after

This **reverses two #989 decisions**, deliberately:

- #989 injected a *small* always-on header and left bulk contents to a tool, because
  environments routinely hold hundreds of facts.
- #988/#989 made the environment diff **summarized by construction** — "+312 facts
  (subtypes cone of 'physical object')", never the enumeration.

Both are superseded. A working memory the agent cannot read is not working memory. The
shape is now: full contents at conversation start, literal diffs thereafter,
`get_environment_facts` as resync. That mirrors how `EnvironmentTracker` already
operates — reconcile gives full state, events give deltas.

**Always literal, with no size limit.** The bound is doctrinal, not mechanical:
`load_subtypes_cone` is discouraged in favour of targeted loads such as
`load_all_related_facts`, and every environment payload uses the 7-field distilled
projection rather than the raw 36-field fact rows (~200 B versus ~1.3 KB per fact,
measured in #989).

A single cone load can still consume the context window — 970002's cone is 4159
descendants, roughly 830 KB projected. The guard against that is prose the model can
ignore. Accepted, because the failure is a degraded conversation rather than a
disclosure or data loss, and a hard cap would make legitimate taxonomy work impossible.

### 5. Reached over new Portal REST routes

The operations exist today only as Portal WebSocket actions (`user:loadEntity`,
`user:selectEntity`, …). The agent gets **new REST routes** mirroring them, rather than
emitting over the WebSocket session it already holds.

`PortalSession._call(action, payload)` accepts any action string, so the WebSocket path
was nearly free. It was rejected because it would point NOUS at the whole
`PortalUserActions` namespace, where `user:deleteEntity` and `user:deleteFact` live.
With REST, the agent's tool transport **cannot reach** a graph delete — no route exists
— rather than merely not having a tool for one. That is the difference between a
structural guarantee and a coding convention, and this codebase has a documented history
of the latter failing silently (`getAllRelatedFactsImpl(uid, null)`).

The nine tools: `load_entity`, `load_entities`, `load_all_related_facts`,
`load_subtypes_cone`, `unload_entity`, `unload_entities`, `select_entity`,
`select_fact`, `clear_environment`.

### 6. Changes carry an `origin`, on the event only

Aperture's environment events gain an optional `origin` (`user` | `agent`), relayed
unchanged by Portal (`forwardToEnvironmentRoom` already spreads the payload). NOUS's
tracker labels its own changes; Viewfinder badges them.

**Not persisted.** Origin annotates the event, not the stored fact. This keeps the
change additive and optional at every layer, at a price: after a NOUS restart the agent
cannot distinguish its own loads from the user's, because conversation state is
deliberately non-durable (`MemorySaver`, #989). A `clear_agent_loads` tool — tidy up
exactly what the agent added, leave the user's work alone — would have been the natural
hygiene operation and is **not implementable** under this choice.

### 7. Environment resolution follows the WebSocket path

The REST routes resolve the environment as Portal's WebSocket auth does —
`getEnvironment(userId)`, the user's default — so the agent changes the environment it
is watching.

Notably this is **not** the JWT's `environmentId` claim, which is minted
(`scoped-token.service.ts:124`) but ignored by Portal's WebSocket auth. Using the claim
would be more correct in isolation and would have the agent acting on one environment
while its tracker watched another. The underlying divergence is filed separately.

### 8. Selection is scoped on the agent path

`SELECT_*` handlers call `requireAuth` but not `requireVisibleCollections`, so selection
is currently unscoped. The new REST routes check visibility before selecting, so the
agent can say "that isn't in your collections" instead of selecting it and then
reporting a confidently empty read — the failure-looks-like-success pattern this whole
chain has been closing.

The existing WebSocket handlers are left alone, so agent and human paths differ. Noted,
not fixed here.

## Consequences

**Enables.** "Show me X" in one step. The graph as a shared reasoning surface rather
than a static view the agent describes from outside. A coherent answer to "what is
this?" after the agent itself moved the selection.

**Costs.** The user's view churns under an agent that loads freely. `clear_environment`
can discard assembled work on the agent's own initiative. Context can be exhausted by
one cone load. A restarted agent loses track of what it loaded.

**Explicitly not this.** Graph writes of any kind, including method invocation and dry
run. Those remain #992's, and nothing here should be read as precedent for them: the
whole argument rests on environment management *not* being a write to shared knowledge.

## As implemented

#995 shipped all eight decisions. Three things this document left open were settled
during implementation, and one consequence turned out to be sharper than stated.

**An absent `origin` means unknown or legacy — not `user`.** §6 declares the field
optional but does not say what absence means; #995's issue body did, and said `user`.
That reading is wrong, and the implementation itself proves it: **cascade evictions
carry no origin at all**. `handleFactDeleted` and `handleEntityDeleted` fire because a
fact or entity left the *graph*, evicting it from every environment holding it — no
actor requested them, so neither `user` nor `agent` is true. A third origin value for
that case would have been scope creep. Consumers must therefore treat absence as
unattributed; Viewfinder badges on `origin === "agent"` and on nothing else. The field
sits on `BaseEnvironmentPayloadSchema` rather than on each of the ~two dozen mutating
request schemas, because enumerating them would silently miss one — and a missed schema
is a change that can never be attributed.

**§5's structural guarantee needs the hardcoded origin to hold.** The REST routes stamp
`origin: "agent"` themselves rather than accepting it from the caller. This is the same
argument as REST-over-WS: these routes exist for the agent and nothing else, so a caller
cannot mislabel itself. A human client that needs them is a signal to split the route,
not to accept an `origin` parameter.

**The tool registry had to split in two.** NOUS's `build_registry()` is also called by
`definition_generator.py` — the ✨ button — so composing the environment tools into it
would let *generating a definition* move the user's screen as a side effect.
`build_agent_registry()` composes both and is used only by the agent loop.

**The context-exhaustion cost is worse than "one cone load".** §4 accepts prompt prose
as the only guard. Measured: `get_subtypes_cone` returns ~254k tokens for 730044 and
~920k for 970002, against a 200k window — so a discouraged-but-reachable tool call does
not degrade the turn, it ends it, on any model. Filed as #999. The prose guard stands
by decision; the number is worth knowing before relying on it.

*Update 2026-10-23 (#999):* what the tools TELL the model is now capped; what the
environment HOLDS is not, so §4 stands. Every NOUS tool answer is held to 40,000
characters and one turn's answers to 240,000 together; the cone, related-fact and
environment reads come a page at a time with an `offset`, and a load's reply repeats at
most 50 of the facts it loaded with their true count. The `<environment>` header's diff is
still uncapped, so a very large load can still crowd out the user's next message.

**Known limit, not a deviation.** `load_entity` resolves an entity's *definitive* facts
(1146/1225/1726), so what lands in working memory is classifications, not relationships:
the agent can load exactly the right entities and still be unable to traverse between
them. `load_all_related_facts` is the tool that carries lateral structure, and the
prompt has to be the thing that knows this. A live navigation attempt failed on exactly
that gap. It bears directly on the premise in §1 and is unresolved.

## Alternatives considered

**Private agent environment.** Rejected — see §2.

**WebSocket emit instead of REST routes.** Rejected — see §5.

**Persisted per-fact origin.** Would have enabled `clear_agent_loads` and survived
restarts. Rejected as too invasive for the value: it changes the shape of objects inside
the environment's `jsonb` fact blob, which every writer and reader must then agree on.

**Approval gates on subtractive operations.** Rejected: designing a confirmation
affordance is a miniature #992, and waiting on it is exactly what this ADR exists to
avoid.

**Hard caps on environment size.** Rejected in favour of doctrine — see §4.
