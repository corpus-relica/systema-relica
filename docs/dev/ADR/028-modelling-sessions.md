# ADR-028: Modelling Sessions: a Step-by-Step Procedure that Fills the Forms' Payloads

**Date**: 2026-09-30
**Status**: Accepted
**Context**: Epic #1157. Modelling sessions (#549, March 2026) had been dormant and broken; they are to be the way a person defines one new concept with help, and later the substrate an agent drives.
**Decision**: Keep the SCION statechart stack and the draft; the procedures fill #1106 payloads and the Modelling forms' writers write the facts; sessions are owned, scoped by Portal's description of the caller, kept as plain data, and committed as one batch after a reviewed preview. An agent only proposes.

Supersedes ADR-009 for the write path (ADR-009 still describes the Reflex workflow engine, which sessions replaced in #559).

## Context

Someone says "I want to define *e-bike*" and runs into complexity: the supertype could be *bicycle* or *motor vehicle*; what sets it apart (electric propulsion) may need a new kind of aspect, which needs its supertype; its parts may or may not exist. A session's stack of nested "define new" steps keeps the person oriented through that.

The March runtime had the right shape and broken basics (audit on #1157): commit could not create an entity (`uid:batch` has no route), reads ignored the caller's collections and failed open (#990), any signed-in user holding a session id could drive it (#991), sessions lived only in memory with no owner, and the procedures wrote facts with their own `createPatterns` that had drifted from MDR-002 (reversed 5519/5536/5343, synonyms as entities, dropped definitions, ungrounded entities).

Meanwhile #1100 made the Modelling forms reliable: one #1106 payload per form, one writer per payload whose facts are checked against `docs/dev/modelling-expressions.md`, Clarity2 content checks (`checkModel`) and Archivist's dry run (#1105) before Submit.

## Decision

1. **Sessions stay.** The server holds the state; each field offers candidates from the graph instead of invented UIDs; each step validates; the Gellish method lives in the procedure. That suits a person and an agent alike (the operator's point when this was questioned).
2. **Procedures fill payloads; the writers write the facts.** Every field names its `payloadPath` in the procedure's #1106 payload. The session previews and commits through `FactOrchestrationService.writeModel`, the same writers, checks and Archivist dry run as the forms, so MDR-002 has one encoding. The procedures are DNKPO, DNKA (replacing DNQualAsp, DNConcAsp and EstDiscAsp), DNKR, DNKRel and DNKO.
3. **Drafts are referenced by UID.** A child procedure's new entity is a draft with a negative session UID; the parent's payload refers to it by that UID. At the commit boundary (`materializeSession`, the one function to change for #1158's reserved real UIDs) every draft gets a temporary UID in Archivist's 1–99 range, payloads are written children first in one batch, and the writers learn each draft's name and category from a request-scoped draft scope (`foundation/core/drafts/draft-scope.ts`), so they need no changes.
4. **Commit writes what was reviewed.** A preview has a key (a hash of the payloads); commit sends the key it was shown and is refused if the session changed since. A rejected batch keeps the session waiting, with Archivist's reasons.
5. **The caller is Portal's description.** Every session request carries `actor` (user id, `user` or `agent`) and `readContext` (visible collections), stamped by Portal from the session, never taken from a payload. The session belongs to the user who started it; anyone else gets "Session not found". Guests can't model, and nothing is read with an empty scope.
6. **State is plain data.** A session is a `SessionRecord` in a `SessionStore` (a file per session on Clarity2's host today, so a restart keeps it; 24 h idle expiry); the statechart is restored from its SCION snapshot for each request; requests to one session run one at a time; every change records its actor.
7. **The agent proposes.** "Suggest" asks NOUS for proposals for the current step; accepting one is the person's own `SET_FIELD`, which records the proposal. NOUS writes nothing.

## Consequences

### Positive

1. A session writes exactly what the matching form writes (pinned by `session-writers.spec.ts` with the real writers).
2. Content checks written for the forms (#1110–#1115) protect sessions too, and vice versa.
3. A later modeller agent (a job, reachable through Portal by any mediator) drives the same protocol as a person: the actor field, pushed state and the proposal shape are already there.
4. A persistent store or reserved real UIDs replace one piece each, behind an interface or at one function.

### Negative

1. One session can define at most 99 new things (kinds, aspects, values) per commit: the temp UID range.
2. A session is lost when Clarity2 restarts until a persistent store exists.
3. The procedures take one supertype per new kind (the forms take several).
4. Draft references cross writers through a request-scoped context rather than a parameter: a new lookup a writer makes must consult it (`draftAt`, `withoutDrafts`) or a draft reads as unknown.

## Where a persistent store will live

Aperture: it is the working-memory service, keeps per-user state in Postgres already, and pushes per-user events. Clarity2 has no database of its own. The `SessionStore` interface is the seam; nothing else in the runtime changes when it lands (#1178). Until then `FileSessionStore` keeps sessions across restarts of a single Clarity2 process: in memory, every restart (in dev, every Clarity2 edit) lost them.

## Alternatives Considered

### The agent fills whole payloads instead of driving sessions
- **Pros**: fewer round trips.
- **Cons**: every UID comes from the model's own lookups; no step-by-step validation or guidance; a different protocol from the person's.
- **Why rejected**: the operator's view, accepted: the statechart stack is the better interface for an LLM too; the payload is what it produces.

### Keep the procedures' own fact patterns
- **Why rejected**: a second encoding of the modelling expressions, already wrong in five places.

### A staging collection for drafts
- **Why rejected here**: drafts must hold uncertain, half-finished work, and staged kinds would leak into the global taxonomy caches. A read-through staging workspace is spiked in #1158 for ingestion-sized work.
