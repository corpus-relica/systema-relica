# ADR-026: NOUS Routes Through Portal as an On-Behalf-Of Client

**Date**: 2026-07-31
**Status**: Accepted — **fully implemented**. #987 (credential forwarding,
per-requester reply routing), #988 (Portal-mediated transport, curated read
tool layer, legacy client removal), #989 (agent rebuild, progress events).
The three-PR chain is complete and the #982 epic closes with it; see
`../../../systema-relica-ctx/982-planning-nous-revival/delta-audit.md`.
**Context**: Reviving NOUS (#982) after ~431 commits of platform drift, into a system that gained collection-scoping default-deny while NOUS was dormant
**Decision**: NOUS reaches the graph exclusively through Portal, authenticated as the requesting user — not directly over WebSocket to Archivist and Aperture

## Context

NOUS (`packages_py/nous`, port 3006) had not been substantively touched since the
`develop-ts` → `main` merge (#458, 2026-02-07). During its dormancy the platform
adopted collection-scoping default-deny (#721 and successors), which changed the
meaning of every read it performs.

### The situation at revival time

NOUS connected directly to Archivist, Aperture, and Clarity2 over unauthenticated
socket.io (`src/clients/base.py` — `sio.connect(url)`, no token, no headers). That was
viable when it was written. It no longer is:

- The string `visibleCollections` appears **nowhere** in NOUS's source. Under
  default-deny, its reads therefore return empty arrays rather than data
  (`fact.service.ts:140,154,168,193,319`), and pull requests throw outright
  (`pull.handlers.ts:41`). NOUS was not merely stale — its read path was dead.
- Archivist and Aperture have **no authentication of any kind**: no guards, no
  handshake inspection, `cors: "*"`. Identity is whatever the message payload claims
  (`archivist.gateway.ts:36`, `aperture.gateway.ts:21`).
- Portal is the **only** enforcement point in the system. Its WebSocket `auth` handler
  re-resolves scope server-side rather than trusting client claims
  (`portal.gateway.ts:257`), and its write path enforces collection access
  (`enforceWriteCollectionAccess`, `portal.gateway.ts:180`).

So "give NOUS its collection scope back" had exactly two possible meanings: teach NOUS
to construct its own `visibleCollections` array, or route it through the component that
already constructs one correctly.

### The second question: whose scope?

Portal forwards NOUS a chat request carrying `message`, `userId`, and a context object
— **but no credential** (`nous-websocket-client.service.ts:96-104`). So NOUS had no way
to act as the asking user even if it wanted to, and any revival would default to a
single shared identity.

Relatedly, NOUS's replies are returned to the frontend with
`this.portalGateway.server.emit(...)` — a broadcast to *every* connected client, not
the requester (`nous-websocket-client.service.ts:28,42,56`). Harmless while NOUS reads
nothing; a cross-user disclosure the moment it answers with scoped data.

## Decision

**NOUS reaches the graph exclusively through Portal, acting as the requesting user.**

Three parts:

1. **No direct Archivist/Aperture/Clarity2 access.** NOUS's bespoke socket clients are
   removed. Portal is its only upstream.
2. **On-behalf-of identity.** Portal forwards the requesting user's credential with the
   chat request; NOUS presents it upstream and therefore inherits exactly that user's
   collection scope. There is no NOUS service account. Correspondingly, NOUS's replies
   are routed to the requesting session rather than broadcast.
3. **Hybrid transport.** An authenticated Portal **WebSocket session** per user carries
   identity, environment context, and the live environment event stream; **REST**
   carries the read tool calls.

The transport split is not aesthetic. Portal's WebSocket surface was built for
Viewfinder and is environment-centric: it lacks `get_entity_category`, `get_model`,
`get_entity_type`, `get_subtypes*`, `get_classified_facts`,
`get_facts_relating_entities`, `list_all_methods`, and `get_kinds` — including the two
tools the traversal doctrine says to call *first* on any entity. Its apparent
substitutes are `LOAD_*` actions that **mutate the user's environment**, so an agent
using them as reads would silently rearrange what the human is looking at. Conversely,
REST alone would forfeit what the session provides: server-side scope re-resolution,
environment awareness, and the `env:<id>` room, into which Portal already forwards the
full Aperture change stream (`ApertureWebSocketClientService.forwardToEnvironmentRoom`
— loaded, unloaded, selected, deselected, renamed, updated).

## Consequences

### Positive

1. **The security boundary is not reimplemented.** Scope resolution stays in one place,
   in one language, owned by the component whose job it is.
2. **An LLM-driven service cannot construct its own authorization.** Whatever the agent
   is persuaded to attempt, it acts within the asking user's scope.
3. **The delta-audit surface collapses.** Reconciliation targets Portal's documented
   surface rather than ~150 Archivist actions reached through bespoke clients.
4. **Answers are scoped per-asker**, so the chat channel stops being a cross-user
   broadcast.
5. **The environment stream comes free** — no Portal changes were needed to give NOUS
   live awareness of what the user is doing.

### Negative

1. **An extra hop.** Every tool call traverses Portal rather than hitting Archivist
   directly.
2. **A startup-order inversion.** Portal starts *after* NOUS, and now NOUS also depends
   on Portal, so its upstream connection must be lazy and retrying rather than
   established at boot.
3. **Two transports to reason about** instead of one.
4. **This contradicts the published architecture** — see below.

### Contradiction with existing documentation

`SERVICE_DEPENDENCY_DIAGRAMS.md` places NOUS at Layer 4 with "Depends on: Archivist,
Aperture (WebSocket)" and shows those edges directly. This ADR removes both edges and
replaces them with a single Portal edge, making NOUS a *downstream* consumer of the
gateway rather than a peer of the business services. That document should be updated
when this lands.

## Alternatives Considered

### Option 1: Repair the direct WebSocket clients
- **Pros**: Fewest moving parts; no Portal changes; lowest latency; preserves the
  published dependency diagram.
- **Cons**: Requires porting Portal's `CollectionScopeService` resolution into Python
  and trusting NOUS to apply it honestly. Puts an LLM-driven service on the
  unauthenticated side of the only security boundary in the system, where Archivist
  will honor any `visibleCollections` array it is handed.
- **Why rejected**: It makes an agent the author of its own authorization. Default-deny
  exists precisely to prevent scope from being asserted by the caller.

### Option 2: Pure REST (mirroring the MCP surface)
- **Pros**: relica-mcp's endpoint map ports one-for-one; stateless; no connection
  lifecycle.
- **Cons**: Forfeits server-side scope re-resolution (REST reads `visibleCollections`
  from token claims and falls back to `[]` — `auth.guard.ts:53-55`), the `env:<id>`
  room, and any future push channel.
- **Why rejected**: The session properties are wanted; the hybrid keeps them at
  negligible cost.

### Option 3: Pure WebSocket
- **Pros**: One transport; `srt_` machine tokens work, since the WS path re-resolves
  scope rather than reading claims.
- **Cons**: Requires adding ~9 read handlers to Portal's gateway, duplicating REST
  routes that already exist, for a single consumer.
- **Why rejected**: Cost without benefit; the hybrid gets the same session properties
  without growing the gateway.

### Option 4: Reuse relica-mcp via `langchain-mcp-adapters`
- **Pros**: The entire tool surface and its maintained descriptions for free, in sync
  by construction.
- **Cons**: relica-mcp binds identity at *process start* from environment variables, so
  on-behalf-of would demand one subprocess per active user. Adds cross-repo deployment
  coupling. Its descriptions are capped at 2KB by a Claude Code client constraint that
  does not apply here.
- **Why rejected**: Fundamentally incompatible with per-user identity — and
  conceptually backwards. The MCP surface is for external integrations acting as a
  configured account; NOUS is an in-platform component acting as the user.

## Scope Clarification (2026-10-02)

This decision governs **NOUS acting as an agent that reads the graph**: there it
holds a user's identity and collection scope, so it goes through Portal. It does
not make NOUS a Viewfinder chat component. NOUS is the package for **all** AI work
in the platform, including utilities such as deriving embeddings (search arc
#952, stage B, #954/#962).

Another service may call such a utility on NOUS **directly**, e.g. Archivist
calling a stateless `embed(texts) → vectors`, because that call reads nothing
from the graph and decides no scope: the reason this ADR routes NOUS through
Portal doesn't arise. Such utilities must stay stateless, with no database
access and no collection scope of their own; anything that reads or writes
graph data on someone's behalf still goes through Portal as above. A caller
treats NOUS as optional and degrades without it (search falls back to
trigram), since Archivist starts before NOUS.

A second such utility since #1309: resolve's judge (`nous.ai/judge`). Archivist
sends a mention with its candidates' evidence cards, which it read under the
caller's collections, and NOUS answers which candidate it is. NOUS still reads
nothing and decides no scope; the cards can carry private text, which goes to
the judge's model provider, as chat's graph text goes to the chat model's.

## Future Considerations

- **Writes are out of scope** for the revival; NOUS is read-only, with method
  invocation limited to dry-run at most. Enabling writes requires a human-approval
  story spanning all three write vocabularies (see `CONTEXT.md`), most likely built on
  Clarity2's existing draft/commit modelling sessions — which today lack the session
  hand-off needed for one actor to propose and another to approve.
- **The `LOAD_*` actions become a feature, not a hazard**, once writes are considered:
  an agent that can put things on your graph is desirable when it is the thing you
  asked for.
- **Revisit if latency becomes a problem.** The extra hop is the price of the boundary;
  if it ever dominates, the answer is caching in NOUS, not bypassing Portal.

## References

- Issue #982 — Revive NOUS + structural/prompt improvements for the post-#458 delta
- ADR-016 — Collection-based multi-tenancy
- ADR-022 — JWT signing authority: Portal delegates to Shutter
- `SERVICE_DEPENDENCY_DIAGRAMS.md` — contradicted; update on merge
- `CONTEXT.md` — NOUS, MCP surface, on-behalf-of, write vocabulary
