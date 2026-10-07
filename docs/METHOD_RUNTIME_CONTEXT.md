# Method Runtime: Context, Implementation & Design Direction

> This document captures the architectural thinking, implementation results, and forward design direction for the **method runtime** — a facility in systema-relica that expresses domain operations as composable procedures over graph primitives, replacing hardcoded SDK logic. Essentially: **Smalltalk implemented on top of Gellish triples.**

## Background: Where This Comes From

### Sightcone (rlc_lightcone)

Sightcone is a full-stack application (NestJS backend + React frontend) built on top of the Relica SDK. It provides a conversational interface to the knowledge graph — users create entities, relate them, attach properties, and explore the graph through natural language.

The dialogue system uses a SCION statechart to manage conversation state, with an LLM handling natural language understanding (intent classification, entity extraction, narration) and the SDK handling all graph operations.

**Write operations in Sightcone's dialogue layer (via SDK):**

```typescript
scopedSdk.physicalObjectOps.createKind({ name, description })
scopedSdk.physicalObjectOps.create({ kindUid, name, description })
scopedSdk.physicalObjectOps.putIn(itemUid, containerUid)
scopedSdk.physicalObjectOps.locate(objectUid, locatorUid)
scopedSdk.physicalObjectOps.makePartOf(partUid, wholeUid)
scopedSdk.physicalObjectOps.connect(aUid, bUid)
scopedSdk.physicalObjectOps.addAspect(entityUid, aspectKindUid, data)
```

Each of these SDK methods is ultimately a composition of fact operations against Archivist. The SDK previously hardcoded these compositions in TypeScript.

### The Insight

These SDK operations are **methods on entity types**, expressed as hardcoded TypeScript instead of as composable definitions over graph primitives. If we express these operations as method definitions over a small set of graph primitives, we get:

1. **The SDK's API surface re-derived from the method system** — same public interface, different internals
2. **Inheritance through the specialization hierarchy** — methods defined on a supertype apply to all subtypes
3. **User-extensible behavior** — new entity types can carry new methods without code changes
4. **Path toward self-describing system** — methods eventually stored in the graph itself

---

## Implementation Status (as of 2026-03-23)

### What Was Built

The method runtime was implemented end-to-end in a single session across 9 PRs (systema-relica #612-615, #617-620; systema-relica-sdk #138), totaling ~2,600 lines added with 42+ tests.

### Architecture

The runtime lives **inside Archivist** — this was the open question from the design phase, answered by the dependency graph that emerged during implementation. The runtime depends on `lineageOf()`, `getNames()`, `findEntityByClassificationAndName()`, and `submitBatch()`, all internal to Archivist.

```
packages/archivist/src/method-runtime/
├── method-runtime.types.ts              # MethodContext, MethodResult, MethodDefinition, DSL IR types
├── method-runtime.module.ts             # NestJS module (imports CoreModule, FactModule)
├── method-registry.ts                   # In-memory registry keyed by kind UID → method name
├── method-runtime.service.ts            # Dispatch: entity → classification → lineageOf → walk chain → execute
├── method-bootstrapper.service.ts       # OnModuleInit — registers methods at startup
├── dsl/
│   ├── method-dsl-parser.ts             # Parse DSL text into bindings + steps (IR)
│   └── method-interpreter.service.ts    # Resolve, bind, emit facts — deterministic execution
└── methods/
    ├── add-qualified-aspect.method.ts   # Qualified aspect DSL definition
    └── add-quantitative-aspect.method.ts # Quantitative aspect DSL definition
```

### Dispatch Flow

```
Client → Portal → Archivist method:invoke handler
  → MethodRuntimeService.invoke(entityUid, methodName, params)
    → getClassificationFact(entityUid) → kindUid
    → lineageOf(kindUid) → [kind, parent, grandparent, ..., ANYTHING]
    → walk chain, check registry at each level
    → first match → parse DSL definition → interpret → submit facts
  → return MethodResult { createdFacts, entityUid }
```

### Access Paths

- **WebSocket**: `method:invoke`, `method:list`, `method:resolve` actions (Portal → Archivist)
- **REST**: `POST /method/invoke` on Portal (used by SDK)
- Both enforce auth via JWT; guest sessions blocked from invoke (write operation)

### Collection Handling (#623)

Facts created by the method runtime need a `collection_uid`. The interpreter resolves this using a three-tier priority:

```
1. Explicit collectionUid from caller (MethodInvokeRequest.payload.collectionUid)
2. defaultCollectionId from user context (resolved by CollectionScopeInterceptor)
3. visibleCollections[0] as last resort
4. null if nothing available (no visible collections, no defaults)
```

**Validation**: If the chosen collection is not in `visibleCollections` (and is not 0/null), the interpreter throws an error. Collection 0 is allowed without validation (globally visible).

**Threading path**: Caller → Portal (REST controller or WS gateway) → ArchivistSocketClient → Archivist method handler → MethodRuntimeService → MethodContext → MethodInterpreterService.resolveCollectionUid().

**MethodContext fields**:
- `visibleCollections: number[]` — user's authorized collections
- `defaultCollectionId?: number | null` — user's preferred collection
- `collectionUid?: number | null` — explicit override from caller

### The DSL

Method bodies are written in a declarative DSL (GEL-inspired syntax) that the interpreter executes deterministically. This is **not** natural language — it is a proper DSL over a known action space.

**Current syntax:**

```
# Bind existing entity by UID + name (auto-resolves missing names)
let $entityRef = $entityUid.$entityName

# Create new entity with generated name
let $aspect = new($entityName-$aspectKindName)

# Find existing entity or create new one (prevents duplicates)
let $value = findOrNew($valueStr, 1726, $scalarKind)

# Create a fact triple (with optional bracket metadata)
$aspect > 1225 > $aspectKindRef
$entityRef > 1727 > $aspect [uom=$uomRef]

# Optional bindings — skip when param absent (trailing ?)
let $uomRef = $unit.$unitName?
```

### DSL Constructs — Implemented

| Construct | Syntax | Purpose |
|-----------|--------|---------|
| Reference binding | `let $ref = $uid.$name` | Bind existing entity, auto-resolve missing names via `getNames()` |
| Entity creation | `let $ref = new(nameExpr)` | Create new entity with temp UID (1-99), allocated in batch |
| Find-or-new | `let $ref = findOrNew(nameExpr, relUid, $classifyVar)` | Reuse existing entity by name+classification, fallback to temp UID |
| Fact step | `$lh > relUid > $rh` | Create a Gellish fact triple |
| Bracket metadata | `[key=$ref]` | Expand uid/name pairs onto fact fields (`uom`, `lhRole`, `rhRole`, `collection`: e.g. `[uom=$ref]` → `uom_uid`, `uom_name`) or texts: `definition` (both definition columns, for individuals), `definedAs` (the library split: partial = text, full = "is a(n) <RH name> " + text, #1267), `partialDefinition` / `fullDefinition` (one column each), `lhName`; a text's `$x` is a param, else a binding's name (`str()`) |
| Optional binding | `$uid.$name?` | Skip binding when param is absent; steps referencing it are omitted |

### Interpreter Capabilities

- **Name resolution**: Auto-resolves entity names from UIDs via `getNames()` when not provided
- **Temp UID tracking**: Allocates temp UIDs (1-99) for new entities, tracks them through fact submission
- **Scalar formatting**: Formats values by scalar kind (rational → 2 decimals, integer → validates whole number)
- **UID coercion**: Handles PostgreSQL bigint-as-string → `Number()` coercion
- **Entity reuse**: `findOrNew` checks existing entities before creating duplicates

### Methods Registered

| Kind | UID | Method | Params |
|------|-----|--------|--------|
| PHYSICAL_OBJECT | 730044 | `addQualifiedAspect` | entityUid, entityName, aspectKindUid, aspectKindName, qualificationUid, qualificationName |
| PHYSICAL_OBJECT | 730044 | `addQuantitativeAspect` | entityUid, entityName, aspectKindUid, aspectKindName, scalarKind, valueStr, unit?, unitName? |

### SDK Integration

SDK `addAspect` now delegates to the method runtime via `portal.invokeMethod()` instead of composing facts directly (scaffold + persist + relate). Routes to `addQualifiedAspect` or `addQuantitativeAspect` based on whether `qualification` is present. **No public API changes** — consumers (including Sightcone) see identical behavior. 105/105 SDK tests pass.

The `PortalAPIClient` interface gained `invokeMethod()`, implemented in `PortalClient` and all adapter/mock files. Protocol package added `MethodActions`, `MethodInvokeParams`, `MethodInvokeResult` types.

### Test Coverage

- 15 DSL parser unit tests
- 34 interpreter unit tests (including scalar formatting, UID coercion, findOrNew, optional bindings, collection resolution)
- 105 SDK tests (all passing, including rewired addAspect path)

---

## Forward Design: DSL Constructs Needed

The following constructs are needed to express the full quintessential modelling suite. They will be added as concrete methods demand them — not speculatively.

### Tier 1: Fact Lifecycle (needed for state management, delete operations)

| Construct | Proposed Syntax | Purpose |
|-----------|----------------|---------|
| Deprecate fact | `deprecate: $lh > relUid > $rh` | Remove/deprecate existing fact by triple pattern |
| Delete fact | `delete: $factRef` | Delete fact by UID reference |

**Needed for**: `setState` (deprecate old state, create new), `removeAspect`, `disconnect`, any "replace the existing X" pattern.

### Tier 2: Query & Control Flow (needed for conditional operations)

| Construct | Proposed Syntax | Purpose |
|-----------|----------------|---------|
| Query binding | `let $existing = query($entity > relUid > *)` | Bind result of graph query into variable |
| Guard/conditional | `guard: $ref exists` or `guard: $entity > relUid > *` | Skip steps or abort when condition not met |

**Needed for**: "Only deprecate old state if one exists", "don't create duplicate relation", deprecate-and-replace patterns generally.

### Tier 3: Iteration (needed for variable-length operations)

| Construct | Proposed Syntax | Purpose |
|-----------|----------------|---------|
| For-each | `for_each: $entity > relUid > $item` | Iterate over relations, execute steps per item |

**Needed for**: methods that fan out over multiple participants, "notify all participants", batch operations over relation sets.

### Tier 4: Message Passing (needed for full object system)

| Construct | Proposed Syntax | Purpose |
|-----------|----------------|---------|
| Method call | `call $entity.method(args)` | Invoke method on another entity — recursive dispatch into runtime |
| Call with binding | `let $ref = call $entity.method(args)` | Invoke method and bind return value |
| Super call | `super(args)` | Delegate to ancestor method — resume supertype chain walk past current kind |

**Needed for**: Cross-entity coordination (event.reschedule calls participant.notify), method composition, method overriding with partial redefinition.

**Implementation notes for `super()`**: The `MethodContext` needs to carry the current resolution position in the lineage. When `super()` is encountered, the interpreter resumes the supertype chain walk starting after the current method's owner kind UID.

```typescript
interface MethodContext {
  entityUid: number;
  params: Record<string, unknown>;
  currentKindUid?: number;  // which kind's method is executing
  lineage?: number[];       // full ancestor chain for super() dispatch
}
```

### Complete DSL Vocabulary (implemented + planned)

| # | Construct | Status | Stage |
|---|-----------|--------|-------|
| 1 | `let $ref = $uid.$name` | **Done** | Binding |
| 2 | `let $ref = new(expr)` | **Done** | Entity creation |
| 3 | `let $ref = findOrNew(...)` | **Done** | Entity reuse |
| 4 | `$lh > relUid > $rh [meta]` | **Done** | Fact creation |
| 5 | `$ref?` optional | **Done** | Optional params |
| 6 | `deprecate: $lh > relUid > $rh` | Planned | Fact lifecycle |
| 7 | `delete: $factRef` | Planned | Fact lifecycle |
| 8 | `let $ref = query(...)` | Planned | Query binding |
| 9 | `guard: condition` | Planned | Control flow |
| 10 | `for_each: pattern > $item` | Planned | Iteration |
| 11 | `call $entity.method(args)` | Planned | Message passing |
| 12 | `let $ref = call ...` | Planned | Message passing + binding |
| 13 | `super(args)` | Planned | Inheritance dispatch |

**Assessment**: These 13 constructs are sufficient to express the full quintessential modelling suite. Constructs 1-5 handle all pure fact-creation operations (createKind, create, spatial relations, aspects). Constructs 6-9 handle state transitions and conditional operations. Construct 10 handles variable-length operations. Constructs 11-13 complete the object system with cross-entity messaging and inheritance.

### Expected Construct Emergence by Operation

| SDK Operation | Needs (beyond current) |
|--------------|----------------------|
| `createKind` | None — `new()` + fact step |
| `create` (individual) | None — `new()` + fact step |
| `putIn/locate/makePartOf/connect` | None — single fact step |
| `removeRelation/disconnect` | Deprecate (#6) |
| `setState` | Deprecate (#6), query-bind (#8), guard (#9) |
| `addParticipant` | None — same pattern as addAspect |
| `reschedule` (domain method) | Deprecate (#6), query-bind (#8), call (#11) |
| Method overriding | Super (#13) |

---

## The Three Evolutionary Stages (Revised)

### Stage 0+: DSL in Code Registry ← **CURRENT**

We skipped pure Stage 0 (imperative TypeScript) and went directly to a **declarative DSL with a deterministic interpreter**, but the method definitions still live in TypeScript files (as string constants), registered by a bootstrapper service at module init. This is Stage 0 in terms of where definitions live (code, not graph) but Stage 1 in terms of how they're expressed (DSL, not imperative).

```typescript
// methods/add-qualified-aspect.method.ts
export const addQualifiedAspectMethod: MethodDefinition = {
  name: 'addQualifiedAspect',
  ownerKindUid: 730044, // PHYSICAL_OBJECT
  params: [...],
  definition: `
    let $aspect = new($entityName-$aspectKindName)
    let $entityRef = $entityUid.$entityName
    let $aspectKindRef = $aspectKindUid.$aspectKindName
    let $qualificationRef = $qualificationUid.$qualificationName
    $aspect > 1225 > $aspectKindRef
    $aspect > 5020 > $qualificationRef
    $entityRef > 1727 > $aspect
  `,
};
```

### Stage 1: Methods as Entities in the Graph

Method definitions move from TypeScript files into the knowledge graph itself. A "method" is an instance of a "method" kind, associated to its owner type via a relation. The DSL text lives in `partial_definition` / `full_definition` on the defining fact.

The bootstrapper would seed these from code on first run, but after that they're queryable, editable, and versionable as graph data. New methods can be defined through the same conversational interface used to define kinds and instances.

### Stage 2: Methods as Triple Collections

The DSL text is decomposed into facts. Each binding and step is an instance of a primitive operation kind. The graph becomes fully homoiconic — methods are knowledge. Bitemporality gives version history for free. Methods can inspect other methods. You could ask the system "what operations does reschedule perform?" and it answers from the graph.

---

## SDK Domain Operations to Re-derive

These are the current SDK operations that should be expressible as methods. **Checked items are already implemented.**

### PhysicalObjectOperations
| Method | What it does (in fact terms) | Status |
|--------|----------------------------|--------|
| `addAspect(entityUid, aspectKindUid, data)` | Create aspect classification + value/qualification facts | **Done** (rewired to runtime) |
| `createKind({ name, description })` | Create entity, submit specialization fact (subtype of physical object) | Not yet |
| `create({ kindUid, name, description })` | Create entity, submit classification fact (instance of kind) | Not yet |
| `putIn(itemUid, containerUid)` | Create containment relation fact | Not yet |
| `locate(objectUid, locatorUid)` | Create location relation fact | Not yet |
| `makePartOf(partUid, wholeUid)` | Create composition relation fact | Not yet |
| `connect(aUid, bUid)` | Create connection relation fact | Not yet |
| `searchKinds(term)` | Text search filtered to physical object subtypes | Query, not a method |
| `getKinds()` | Get subtypes of physical object | Query, not a method |
| `get(uid)` / `getKind(uid)` | Get definitive facts | Query, not a method |
| `getContained()`, `getConnections()`, etc. | Query facts by relation type UID | Query, not a method |

### AspectOperations
| Method | Status |
|--------|--------|
| `createKind(data)` | Not yet |
| `searchKinds(term)` | Query, not a method |
| `getQualificationsForKind(uid)` | Query, not a method |

### OccurrenceOperations
| Method | Status |
|--------|--------|
| `createOccurrence` / `setOccurrencePeriod` / `setOccurrencePoint` / `addInvolvement` | Implemented (atomic decomposition, epic #686) |
| `getEvent(uid)` / `getOccurrence(uid)` | Query, not a method |

### Other Domains
- **StateOperations**: Not yet — needs deprecate + query-bind constructs
- **ScaleOperations**: Queries only, not methods
- **FactOperations**: Already primitive-level

---

## Quintessential Type UIDs

| Type | UID | Description |
|------|-----|-------------|
| ANYTHING | 730000 | Universal parent |
| PHYSICAL_OBJECT | 730044 | Tangible entities |
| ASPECT | 790229 | Properties/qualities |
| ROLE | 160170 | Participation types |
| RELATION | 2850 | Connection types |
| STATE | 790123 | States of being |
| OCCURRENCE | 193671 | Events/processes |

## Method Returns as Quintessential Models

### The Problem

Currently, method execution returns a raw `MethodResult` containing `createdFacts`, `deletedFacts`, and `entityUid`. This is fine for fire-and-forget writes where the SDK doesn't need to inspect the result, but it breaks down when:

- A client wants to use the result immediately (e.g., display the aspect just created)
- Read operations are expressed as methods (not just writes)
- Methods compose — one method's output feeds another's input

Raw triples are too low-level for client ergonomics. But forcing results through a full quintessential model of the parent entity is overkill — the client has to dig through it to find the thing it asked about.

### The Insight

The quintessential types (Physical Object, Aspect, Role, Relation, Occurrence) already cover every entity in the graph. Any method result — whether from a write or read operation — involves entities that are one of these types. The quintessential model schemas already know how to represent them. There's no need for a new intermediate format.

### Return Type Specification

Methods declare what they return using quintessential types. The runtime constructs the appropriate model(s) from the result entities by piping them through Clarity2's existing model readers.

**Single return:**
```typescript
returns: 'IndividualAspect'
```
Client gets back one `IndividualAspect` model — e.g., from `addQuantitativeAspect`.

**Homogeneous collection:**
```typescript
returns: 'IndividualAspect[]'
```
Client gets back an array of the same quintessential type — e.g., from "get all aspects of this entity".

**Heterogeneous structured return:**
```typescript
returns: {
  entity: 'IndividualPhysicalObject',
  aspects: 'IndividualAspect[]',
  roles: 'KindOfRole[]',
}
```
Client gets back a named object where each field is a quintessential model or array of them. The method author decides how to structure the result for the use case. E.g., "get the full profile of this entity" returns `{ entity, aspects, components, roles }`.

### Execution Flow (Proposed)

```
Method execution (Archivist)
  → produces facts + entity UIDs
  → MethodResult includes result entity UIDs keyed by return spec fields
  → post-execution step: for each return field, call Clarity2 model reader
      with the entity UID and expected quintessential type
  → assembled quintessential models returned to client
```

### Implications

1. **Read methods become viable.** A read method is just a method whose DSL queries facts (via `query()` binding) and returns quintessential models without creating/modifying anything. The return type makes the result ergonomic.

2. **SDK ergonomics preserved.** The SDK already understands quintessential types. Method results arrive in the same shapes the SDK uses everywhere else. No new client-side abstractions needed.

3. **Clarity2 as return assembler.** Clarity2's model readers already transform triples into quintessential models. The method runtime just needs to call them as a post-processing step — no new transformation logic.

4. **Composability.** When methods call other methods (Tier 4: message passing), the return value is a typed quintessential model that the caller can destructure and use in subsequent steps.

### Open Questions

- Should the return assembly happen at Archivist (calling into Clarity2) or at Portal (orchestrating both)?
- How does the DSL declare which entity UIDs map to which return fields? Probably the `$variables` from the DSL body.
- Should methods that don't need a model result (pure side-effect writes) still return one, or keep the current raw `MethodResult`?

---

## Key Architectural Constraints

1. **The LLM does NOT interpret method bodies.** The LLM's role is natural language → intent classification, entity resolution, parameter extraction. Method execution is deterministic — a parser/interpreter over a known action space.

2. **The runtime lives inside Archivist.** Decided by implementation — the runtime depends on Archivist-internal services (`cacheService.lineageOf()`, `gellishBaseService.getNames()`, `gellishBaseService.findEntityByClassificationAndName()`, `submissionService.submitBatch()`).

3. **The SDK is a convenience layer.** Its public API doesn't change. Internally, write operations delegate to `portal.invokeMethod()`. Read operations may also be expressed as methods when they need structured quintessential model returns (see "Method Returns as Quintessential Models" above).

4. **Consumer apps see no change.** Sightcone's dialogue layer continues calling `sdk.physicalObjectOps.addAspect()` — the runtime swap is invisible.

## Kind Placement Problem

Currently `createKind` always places new kinds as direct subtypes of physical object. In practice, a new kind should be placed at the most appropriate point in the existing taxonomy.

**Hybrid approach**: LLM proposes a supertype chain based on world knowledge (telescope → optical instrument → scientific instrument → ...), then each proposed type is searched against the existing graph. Where the existing taxonomy meets the proposed chain, insert the new kind. Create intermediate types only if needed.

This is itself a method — `placeKind(name, description)` — that composes graph queries with LLM-assisted classification.

## PIM / Productivity Domain Layer

The longer-term vision: Sightcone evolves from tech demo to personal assistant. The method runtime enables **domain profiles** — curated type hierarchies with pre-defined methods:

```
SDK Core (quintessential):  PhysicalObject, Aspect, Occurrence, State, Relation
                                    ↑
Domain Profile (PIM):       GroceryItem, Meeting, Task, Contact, Inventory
                                    ↑
Service Connectors:         Google Calendar, Todoist, Notion, ...
```

A "meeting" is an Occurrence with methods like `reschedule`, `invite`, `cancel` — all expressible as DSL definitions. The domain profile seeds the graph with type definitions and their methods. Users extend by creating subtypes that inherit everything.

The system's capabilities become **emergent from the data**. You don't ship code that knows how to reschedule meetings. You ship an interpreter that reads method definitions and executes them.

## Relevant Repositories

| Repo | Role | Relationship to Runtime |
|------|------|------------------------|
| `systema-relica` | Primary monorepo — services, contracts | **Home** of the runtime (inside Archivist) |
| `systema-relica-sdk` | SDK packages (backend/frontend/protocol) | Convenience layer — delegates to runtime via `invokeMethod()` |
| `rlc_lightcone` (Sightcone) | Full-stack app with conversational UI | First consumer — validates runtime via unchanged behavior |

## Service Architecture Reference

| Service | Port | Role |
|---------|------|------|
| Portal | 2204 | API Gateway — routes `method:*` to Archivist, exposes `POST /method/invoke` |
| Archivist | 3000 | Knowledge graph persistence + **method runtime** |
| Clarity2 | 3001 | Object-Semantic Mapping |
| Aperture | 3003 | Environment / working memory |
| Shutter | 3004 | Authentication |
| Prism | 3005 | System init / health |
| NOUS | 3006 | AI/ML inference |

## Implementation PRs

| PR | Repo | Title | Lines |
|----|------|-------|-------|
| #612 | systema-relica | WebSocket contracts for method runtime | +165 |
| #613 | systema-relica | Method runtime module in Archivist (registry, dispatch, handlers) | +370 |
| #614 | systema-relica | DSL, interpreter, and first two methods (addQualified/QuantitativeAspect) | +1,068 |
| #615 | systema-relica | Portal WebSocket routing for method:* actions | +112 |
| #617 | systema-relica | Portal REST endpoint POST /method/invoke | +126 |
| #618 | systema-relica | Fix UID string coercion and scalar value formatting | +182 |
| #619 | systema-relica | findOrNew DSL binding for value entity reuse | +128 |
| #620 | systema-relica | Optional ref bindings in method DSL | +74 |
| #138 | systema-relica-sdk | Rewire addAspect to delegate to method runtime | +303/-61 |

---

*Created: 2026-03-22 (design phase)*
*Updated: 2026-03-23 (collection handling #623, forward design documented)*
*Source: Architectural discussions during Sightcone v0.2.0 development and method runtime implementation session*
