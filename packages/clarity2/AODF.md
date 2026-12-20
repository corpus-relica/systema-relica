# Clarity2 Service - AODF Documentation

Domains-first semantic modeling service implementing the Gellish Ontological Modelling Language with clear architectural boundaries and primitive-based temporal handling.

## Service Identity

**Service Name**: Clarity2  
**Port**: 3007  
**Mental Model**: "The Semantic Layer" - Domain-driven semantic modeling with primitive-based instancing  
**Dependencies**: Archivist (WebSocket)  
**Database Access**: None (service-mediated through Archivist)

## Purpose & Scope

Clarity2 provides semantic model operations and entity classification using a domains-first architecture. The service organizes functionality by semantic domains (physical-object, aspect, role, relation, occurrence, state, information) with temporal entities implemented as instancing primitives rather than separate domains.

### Architectural Principles

- **Domains-First Structure**: Clear separation by semantic domain, not technical layers
- **Primitive-Based Temporal**: Point-in-time and period-in-time as foundational building blocks
- **Orchestration Pattern**: Central coordination of domain services
- **Gateway Abstraction**: Clean WebSocket API with contract validation

### UIDs are text (#31)

Clarity2 holds every UID as the one `Uid` type of `@relica/types` (#26): text, digits or a `#` number, compared with `===` and ordered with `compareUids`, never `Number()`, `<` or `-`. The UID lint rule is an error here.

- **A value that isn't a UID is refused, never converted.** The read handlers and `requirePreviewScope` check with `isUid`; every `ArchivistService` method calls `assertUid` before it asks Archivist; `getEntityType` and `getEntityCategory` throw (`UnresolvedEntityError`) where they used to answer "kind" / "anything". A session's read context and its commit's collection must be UID text.
- **An empty pick is `null`**, never 0 or "0" (`filter(Boolean)` keeps "0"). A parent a definition quad can't find is `null` too.
- **Temporary UIDs are the text "1" to "99"**: a writer numbers its new things from a counter through `domains/temp-uids.ts` (`tempAfter`, `tempTaker`, `tempsLeftAfter`), never `uid + 1`, which joins text.
- **A number's UID is its written value** (MDR-003): the forms write it through `numberUidOf` / `numberKindOf` (`domains/individual-aspect.ts`), never look it up by name, and write its 1726 only when the caller sees none (`getValueKinds`).
- **A session's draft is known by a `{draft: id}` marker**, its id negative text ("-1", …, `draftId` / `isDraftId`), never by its sign; a session file stored before #31 is dropped (`SESSION_SCHEMA_VERSION`).
- The GEL placeholder the session's semantic queries match on (`?1`) is a number, not a UID.

## Architecture Overview

### Directory Structure

```
packages/clarity2/
├── src/
│   ├── main.ts                           # NestJS bootstrap (port 3007)
│   ├── app.module.ts                     # Root module configuration
│   │
│   ├── foundation/                       # Core services and primitives
│   │   ├── foundation.module.ts
│   │   ├── core/
│   │   │   └── archivist/               # Archivist service integration
│   │   │       └── archivist.service.ts
│   │   └── primitives/
│   │       ├── relational/              # Relational primitives (binary facts, names)
│   │       │   ├── binary-fact.primitive.ts
│   │       │   └── name/name.writer.ts       # Add Name (#1194)
│   │       └── instancing/              # Instancing primitives
│   │           ├── collection.primitive.ts
│   │           ├── date.primitive.ts
│   │           ├── point-in-time.primitive.ts    # Temporal primitive
│   │           └── period-in-time.primitive.ts   # Temporal primitive
│   │
│   ├── domains/                         # Business domains
│   │   ├── domains.module.ts
│   │   ├── physical-object/
│   │   │   ├── shared/                  # Cross-order utilities
│   │   │   ├── definition/              # Definition order operations
│   │   │   │   ├── physical-object-reader.service.ts
│   │   │   │   └── physical-object-writer.service.ts
│   │   │   ├── knowledge/               # Knowledge order (future)
│   │   │   └── requirements/            # Requirements order (future)
│   │   ├── aspect/
│   │   │   ├── definition/
│   │   │   │   ├── aspect-reader.service.ts
│   │   │   │   └── aspect-writer.service.ts
│   │   │   └── shared/
│   │   ├── role/
│   │   │   └── definition/
│   │   ├── relation/
│   │   │   └── definition/
│   │   ├── occurrence/
│   │   │   └── definition/
│   │   │       ├── occurrence-reader.service.ts
│   │   │       └── occurrence-writer.service.ts  # Uses temporal primitives
│   │   ├── state/
│   │   │   ├── definition/                # state.reader.ts (#1155), state.writer.ts
│   │   │   ├── individual/                # state-individual.reader.ts (#1155)
│   │   │   └── shared/                    # state.validator.ts, state.constants.ts
│   │   ├── temporal-entity/             # temporal-entity.writer.ts (#1126)
│   │   └── information/
│   │       ├── definition/                # information.reader.ts, kind-of-information.writer.ts, qualify-information.writer.ts, piece-of-information.writer.ts
│   │       ├── individual/                # information-individual.reader.ts
│   │       └── shared/                    # information.validator.ts, information.constants.ts
│   │
│   ├── orchestration/                   # Service coordination
│   │   ├── orchestration.module.ts
│   │   ├── fact-orchestration.service.ts
│   │   ├── readers/
│   │   │   └── model-reader-orchestrator.service.ts
│   │   └── writers/
│   │       └── model-writer-orchestrator.service.ts
│   │
│   ├── gateway/                         # WebSocket API layer
│   │   ├── gateway.module.ts
│   │   ├── events.gateway.ts            # Main WebSocket gateway
│   │   └── handlers/
│   │       ├── model-gateway.handler.ts
│   │       └── fact-gateway.handler.ts
│   │
│   ├── model-retrieval/                 # Legacy compatibility
│   │   └── model-retrieval.service.ts
│   │
│   ├── validation/                      # Cross-cutting validation
│   │   ├── model-validation.service.ts
│   │   └── model-type-detector.service.ts
│   │
│   ├── types/                           # Type definitions
│   │   ├── base-entity.ts
│   │   ├── semantic-models.ts
│   │   └── temporal.types.ts
│   │
│   └── constants/
│       └── index.ts                     # UIDs and business constants
│
└── test/
    ├── unit/
    │   ├── foundation/
    │   │   └── primitives/
    │   │       ├── relational/
    │   │       └── instancing/
    │   │           ├── point-in-time.spec.ts
    │   │           └── period-in-time.spec.ts
    │   ├── domains/
    │   │   ├── physical-object/
    │   │   ├── aspect/
    │   │   ├── occurrence/
    │   │   │   └── occurrence-temporal.spec.ts
    │   │   └── [other domains]/
    │   ├── orchestration/
    │   └── gateway/
    ├── integration/
    └── e2e/
        └── temporal-workflows.spec.ts
```

## Domain Architecture

### Foundation Layer

**Purpose**: Provides core services and primitive building blocks

#### Core Services

- **ArchivistService**: WebSocket client for data persistence
  - Location: `foundation/core/archivist/archivist.service.ts`
  - Handles all graph reads and writes via Archivist service

#### Primitives

- **Relational Primitives**: Binary facts (Create Binary Fact, #1124) and names (Add Name, #1194). Classifications are written by each individual form's writer; the general `ClassificationWriter` went with Classify Individual in #1127
- **Instancing Primitives**: Collections, dates, and the point and period readers (their writing moved to `domains/temporal.ts` and the Temporal Entity domain, #1119, #1126)

### Domain Services

Each domain follows a consistent pattern:

```typescript
interface DomainStructure {
  shared/          // Cross-order utilities and helpers
  definition/      // Definition order operations (readers/writers)
  knowledge/       // Knowledge order operations (future)
  requirements/    // Requirements order operations (future)
}
```

#### The common model (#1226, #1227)

- **Read schemas (#1247).** `@relica/types` `schemas/quintessential` describes exactly what the readers return, one schema per category and nature (`ValueModelSchema` for a value). It describes reads only: write input is the form payloads. `types/base-entity.ts` and `types/semantic-models.ts` re-export those types, so there is one definition. Every reader spec calls `expectReadModel(model)` (`types/__tests__/expect-read-model.ts`), which checks the model strictly against its schema. So a new model field goes into the schema in the same change (rebuild `@relica/types`), or a spec fails.

- `EntityBaseService.retrieveKindOfEntityModel` is the base every kind reader spreads: name, definitions, `supertypes` (named `{uid, name}`; #1247 folded `supertype_refs` into it), the kind's `values` / `values_total` / `value_of`, its direct `subtypes` and `individuals` (`* > 1146 / 1225 > kind`, the first 25 by UID, `KIND_LIST_SHOWN`, with `*_total`), and its `names`. `retrieveIndividualEntityModel` gives `classifiers` (named, likewise) and `names`. A value's model (`ModelReader.readValueModel`) has `names` too.
- `other_relations` (#1228, `foundation/core/entity/other-relations.ts` `otherRelations`): the entity's one-step facts no panel section shows, grouped by relation (busiest first), each as its stored sentence `{factUid, lh, phrase, rh}`, the first 10 per relation with a `total`. The base models leave out the common part (1146, 1225, 1726 either side, and name facts); each reader passes what its sections read (`Covered`: relations with the role the entity plays in them, plus facts it read through a cone or that a section shows, by fact UID) and its list replaces the base one. A reader that adds a section must add its relations to its `Covered` list, or the facts show twice. The pure fact helpers (`rowsOf`, `lhRef`, `rhRef`) live in `foundation/core/entity/fact-refs.ts`; `domains/one-step.ts` re-exports them.
- **Read by role, never by side (#1248).** A reader asks which role the entity plays in a fact, not which side it is stored on: `relatedAs(uid, facts, rels, 1 | 2 | "either", book)`, `firstRelatedAs`, `factsPlaying` (`foundation/core/entity/by-role.ts`, re-exported by `domains/one-step.ts`), and `phraseAs` for how a fact reads from the entity's end. The book (`loadReadings(archivist, relationsIn(facts, …), scope)`, `readings-book.ts`) holds each relation's name and its 6066/1986 phrases (6066 base phrases are Gellish 2020's forward phrases, #17), read in the caller's collections, sorted by which role they read first (`relation-readings.ts`, the same table Create Binary Fact stores facts by), so a fact stored in the backward reading (the library's 5343, 5620, 5738) reads like a forward one. The exceptions are ONE list, `@relica/types` `ORIENTATION_EXCEPTIONS`, each with its reason and the issue that retires it: the 13 swapped-tag relations, 5138 with its subtypes, stored with role 2 (the located thing) on the left, read by their phrases, and four of them (4692, 5880, 5895, 5896) whose 2020 tags are still 2012's (`stored-role-2-first-tags-swapped`, #17). A phrase the relation doesn't record, or none, reads as stored (role 1 on the left, logged once per relation), and a failed lookup reads everything as stored. Read facts on both sides (`getAllRelatedFacts`, a cone from `getConeUids`), not with a left-side fetch, and give a reader's book every relation it reads, including those read on other things' facts (a state's neighbours' 4872, aspects' 5020/5025: `ASPECT_VALUE_RELATIONS`). `orientation-policy.spec.ts` fails on any lh/rh UID read in a reader that has no `orientation-policy:` reason (the spine, or rows whose sides Archivist decides: the role-player walk). Spec fixture: `foundation/core/entity/__tests__/dev-readings.ts` (dev's phrases; `devReadings()`, `devBook()`).
- `names` (`foundation/core/entity/entity-names.ts` `namesOf`): the facts that relate the thing to itself with 1981, 1982, 1983, 5523, 1984, 1985, 5668, 6066 or 1986, in that order, each once, with the fact's language unless it is English (910036) or international (589211). A library symbol ("megaohm is symbolised by Mohm") is read from `rh_object_name`, as search's `nameTextOf` reads it.

#### Physical Object Domain

- **Readers**: Retrieve physical object models, hierarchies, relationships
- **Writer**: `PhysicalObjectWriter` writes Define Kind of Physical Object's `kind-of-physical-object` payload (#1110) and Individual Physical Object's `individual-physical-object` payload (#1117): a 1225 per kind (the description in both columns), synonyms/abbreviations/codes, each aspect row as Individual Aspect writes it with the object as owner (`domains/individual-aspect.ts`; a new value two rows share is added once), each involvement occurrence first, `occurrence > R > object` with R's first forward phrase (else its name), and `object > 1190 "is a part of" > whole`; routed by its nature and category (the `individual-physical-object` key). Its check (`checkIndividualPhysicalObject`) takes kinds of physical object, the aspect rows as Individual Aspect checks them, an individual occurrence with R under 4767 (not 4767 or 5083), and individual physical objects as wholes. An untagged individual is refused
- **Integration**: Works with aspects, roles, and parts
- **Individual reader** (#1229): `PhysicalObjectIndividualReader` reads the object's facts once plus two cones (4767, and the 1273 cone via `aboutRelations`): `part_of` / `parts` (+ `parts_total`, first 25; `part > 1190 > whole`), `takes_part_in` (R in the 4767 cone but not 5083, the object as role 2, named from its end: R's first backward phrase, `phraseAs`), `current_states` (of its 5448 states, those with no 1199 out of them, one per state kind, with `since_ms` from the state's 4872 period; `states_total`), `aspects` (exact 1727 with kind and value, as an occurrence's and a state's; `aspects` is the Individual Physical Object payload's rows), `located_in` / `contains` (5138, through its orientation exception: the located thing is role 2, stored on the left), `connected_with` (1487, either side), `presents` (4996, carrier first), `described_in` (1273 cone + 5586, subject first, each with its stored phrase, so "is depicted in" shows as such) and `place_of` (`occurrence > 5083 > object`)

#### Aspect Domain

- **Purpose**: Handles qualities, properties, and characteristics
- **Operations**: Create/retrieve aspect models and classifications
- **Readers** (#1156): every kind model carries its `values` (`* > 1726 > kind`, the first 25 by UID, `KIND_VALUES_SHOWN`), `values_total` and `value_of`, read once by the base kind model (`EntityBaseService.retrieveKindOfEntityModel`, `ArchivistService.getKindValues`) since #1226, so a scale lists its units and `AspectReader` only sets the category. `AspectIndividualReader` gives an aspect its possessors (`possessed_by`, `possessor > 1727 > aspect`: the aspect is on the RH, so it reads `getAllRelatedFacts`, exactly 1727) and its `qualification_value` (`> 5020 > quality`, or `> 5025 > number` with the fact's unit), all as `{uid, name}`. A time (#1231) also gets `time_of` (`thing > R > self`, R exactly 4872, 4871, 4800 or 4866, each a `{relation, thing, factUid}`), `start_of` / `end_of` (`period > 1384 / 1281 > self`, a point's) and, for a date, day, month or year in time, `calendar_date` from its UID (`calendarDateOf`, YYYYMMDD / YYYYMM00 / YYYY0000); a point or period is detected from the base model's `classifiers`. A value itself (1726 only, nature `qualification`) is read by `ModelReader.readValueModel`: name, definitions, `value_of`, its own `values`, `names`, and what it says as a piece of information (#1186, see the Information Domain).
- **Writers**: `AspectWriter` writes Define Kind of Aspect's `kind-of-aspect` payload (#1111) and Individual Aspect's `individual-aspect` payload (#1118): one aspect of one individual, `aspect > 1225 > kind`, `owner > 1727 > aspect` and its value (`> 5020 > quality`, a new quality also `> 1726 > kind`; or `> 5025 > number` with the unit on the fact, the number interned by its text under 928234), through the shared `domains/individual-aspect.ts`; routed by its nature and category (the `individual-aspect` key). Its check takes one owner of any category, refuses roles, information kinds and values as the kind, and checks the value against its mode. An untagged individual aspect is refused. `QualifyAspectWriter` writes Qualify Aspect's `qualify-aspect` payload (#1122): new values of an existing kind of aspect, each `value > 1726 > aspect` with the definition split, through the shared `domains/qualification.ts`; routed by its tag (`ModelType.QUALIFY_ASPECT` in both detectors' `simpleTypes`). Its check refuses information kinds, roles and values, and a name the kind already has. An untagged model is refused

#### Role Domain

- **Purpose**: Kinds of role: what plays them, what requires them
- **Reader** (#1232): `RoleReader` adds `possible_players` and `required_by` (`relation > 5944 / 5945 > role`, Gellish 2020, #16). On 2020 "by definition a role of" (5343) is the grant itself, so the old `by_definition_role_of` list is gone (#16). The players come from Archivist's one walk (#1246, `fact:getPossibleRolePlayers`, `ArchivistService.getPossibleRolePlayers`, with the caller's collections): the role's cached lineage, nearest first, the first level with any grant of 5343 or its subtypes, read by phrase, the same walk validation uses; `playersFrom` names each `{uid, name, grantedBy, own, factUid}`. Don't walk the chain in Clarity2 again
- **Writer**: `RoleWriter` writes Define Kind of Role's `kind-of-role` payload only (#1112): 1146 per supertype, the player (5343), the possessor for a role of an aspect (5738), requiring relations (5944/5945), alternative names; the player is written `player > 5343 "can by definition possibly play a role as a" > NEW` (#16). An untagged role model is refused

#### Relation Domain

- **Purpose**: Kinds of relation: their roles and how their facts read
- **Reader** (#1232): `RelationReader` gives `required_roles` `{role1, role2}`, each `{uid, name, definedOn: {uid, name}}` (the relation or the ancestor that declares it, from `getRequiredRoleKinds`), and `realization_of` / `realized_by` (5091 both ways). A relation's reading phrases are its `names` (6066/1986; its 1981 names are noun names, #17). `RelationIndividualReader` gives the common individual model only
- **Writer**: `RelationWriter` writes Define Kind of Relation's `kind-of-relation` payload only (#1113): 1146 per supertype, the roles it narrows (5944/5945), its reading phrases (6066 forward "is a base phrase for", 1986 inverse "is an inverse phrase for", Gellish 2020's, #17; `RELATION_PHRASE_RELATIONS`), which are its only alternative names. An untagged relation model is refused

#### Occurrence Domain

- **Purpose**: Events, activities, and happenings
- **Writer**: `OccurrenceWriter` writes Define Kind of Occurrence's `kind-of-occurrence` payload (#1114): 1146 per supertype, defining aspects (shared with Kind of Physical Object, `domains/defining-aspect.ts`), defining involvements occurrence first with the phrase that reads that way (`DEFINING_INVOLVEMENTS` in `@relica/types`), alternative names including noun forms (1984) and active forms (1985). An untagged kind is refused
- **Individuals**: the same writer writes Individual Occurrence's `individual-occurrence` payload (#1119): a 1225 per kind (the description in both columns), synonyms/abbreviations/codes, the period (`occurrence > 4872 > period`, picked or new: a new period and its points as `openPeriod`/`findOrCreatePoint` write them, `domains/temporal.ts`), the place (`> 5083 >` an individual physical object), each involvement occurrence first with R's first forward phrase (`domains/forward-phrase.ts`), parts and wholes `part > 1254 > whole`, previous and next `earlier > 1388 > later`; routed by its nature and category (the `individual-occurrence` key). Its check (`checkIndividualOccurrence`) takes kinds of occurrence, a period in time or a new period's times (start required, end after it, the time kind visible), any individual as involved with R under 4767 (not 4767 or 5083), and individual occurrences in the four lists. An untagged individual is refused. `OccurrenceIndividualWriter` is gone; the reader stays
- **Readers** (#1226): `OccurrenceIndividualReader` reads exact relations as `{uid, name}`: `location_in_time` is the occurrence's exact 4872 period, else its exact 4800 point (4871 deadlines and the rest of the 4800 cone don't count), and `involvements` are `{relation, thing, factUid}` from the 4767 cone with the occurrence as role 1 (its facts on both sides, the cone from `getConeUids`, #1248), place 5083 left out

#### State Domain

- **Purpose**: Kinds of state, what a thing can be in, and the states physical objects are in (`enterState` classifies a state by one)
- **Writer**: `StateWriter` writes Define Kind of State's `kind-of-state` payload (#1115): 1146 per supertype, defining aspects (shared with Kind of Physical Object, `domains/defining-aspect.ts`), alternative names. It also writes Individual State's `individual-state` payload (#1120) as `enterState` does: `state > 1225 > kind` (description in both columns) and `object > 5448 "is in state" > state`, then the state's aspect rows as Individual Physical Object's (`aspectRowFacts`, `domains/individual-aspect.ts`); `checkIndividualState` takes an individual physical object, a kind of state that isn't an occurrence (the shared `domains/individual.ts` checks) and complete aspect rows (`aspectRowErrors`). No time and no order (#110). An untagged model is refused
- **Readers** (#1155): `StateReader` gives a kind of state the common kind model and its `definitive_kinds_of_aspects`, read with the physical-object reader's code (`domains/kind-grants.ts`: the 2070/5848/5738 core samples, which hold every fact touching the kind or a supertype on either end (#1251); a grant is a fact's role-2 end, granted by its role-1 end, read by role with the #1248 book (`grantsOf`), so the library's aspect-first facts count and a fact in which the kind plays role 2 doesn't; ordered by `getAncestors`, each with its 5283 value, read by role from the aspect's facts; `possibleRolesOf` reads a kind of physical object's possible roles the same way, from the core samples of 5343 and each of its subtypes, #16). `StateIndividualReader` reads the state's facts once (`getAllRelatedFacts`, exact relation UIDs): `state_of` (`thing > 5448 > state`), `period` (`state > 4872 > period`, through `PeriodInTimeReader`: `start_ms`, `end_ms`, `duration_ms`, end null while current), `previous_state` / `next_state` (`earlier > 1199 > later`, each with its own period, as states of one thing share a name), `began_by` / `ended_by` (`cause > 4671 / 4672 > state`) and `aspects` (exact 1727, each with its 1225 `classifier` and its value through `aspectValue`, one read per aspect). Both routed from `ModelReader`; `TypeDetector.detectFromUid` gives the "state" domain. Role and "anything" individuals (coordinate systems, wind directions, collections, ordered triples) have no reader: `ModelReader` gives them the common individual model with their category (#1226). Only 5448 itself counts for `state_of`, so a state tied to a thing by another relation (e.g. "intended being in state") shows none

#### Information Domain

- **Purpose**: Kinds of information (970002 ⊂ aspect, its own category since #866): documents, data sets, records, procedures
- **Readers**: `InformationReader` and `InformationIndividualReader` (#885). Since #1156 every reference is `{uid, name}`; a kind lists its pieces of information as `values` (as `AspectReader` does). Since #1186 a piece of information is a value (#1121), read by the value model below; the individual reader serves the platform's own individuals (method definitions, image data sets): `carriers` and its own `status` (its 1727 aspect and that aspect's 5020 value), with no versions or parts (#863's work and slices became values, migration 031), so a 1393 or 5444 fact on an individual shows under Other relations. Since #1233 a piece also has `about` (`subject > R > information`, R in the 1273 cone read with `getConeUids`, which holds Relica's "is depicted in", plus 5586), `output_of` / `input_to` (`occurrence > 4786 / 4785 > information`), and for a method definition `method_for_instances_of` (`kind > 2069 > method`) and `possessed_by` (`kind > 1727 > method`); a kind of information has `about` (`kind > 5620 > subject kind`, information first); a value's model (a piece made on the Information form) has `about` and `carriers`, and since #1186 everything an individual piece has: `status`; the version tree it belongs to (`versions`, oldest first, each with its status and `next_of`; `current_versions` is every end of the tree, so a branch has several, as Part 4 §7.1.4 versions are their own documents); `includes` / `included_in` (`whole > 5630 > piece`, whole first; on Gellish 2020 the whole plays role 2, so 5630 is an orientation exception, #21); `output_of` / `input_to` and `possessed_by`. The status and the tree are read by the shared `domains/information/shared/information-reads.ts` (`statusOf`, which the individual reader uses too, and `versionTree`, which walks nothing itself: it reads Archivist's relation tree along 1393 (`ArchivistService.getRelationTree`, `fact:getRelationTree`, #1358), the walk the `getVersions`/`getCurrentVersions` methods read, and adds names, statuses and `next_of`, so the panel and the methods name the same versions and the same current ones; a version with a next version past the 100 cap isn't current). Viewfinder's value panel (`KindDetails/ValueInformation.tsx`) shows each section only when it has something, so a colour or a unit shows only what it is a value of.
- **Writers**: `QualifyInformationWriter` writes Qualify Information's `qualify-information` payload (#1123): new values of information or any kind under it, each `value > 1726 > kind` through the shared `domains/qualification.ts`, as Qualify Aspect's; routed by its tag (`ModelType.QUALIFY_INFORMATION` in both detectors' `simpleTypes`). Its check takes a pick that is information or under it whatever category it reports (a copy of a drawing, a vendor document), and refuses aspects outside information, values, individuals and a name the kind already has. `KindOfInformationWriter` writes Define Kind of Information's `kind-of-information` payload only (#1116): 1146 per supertype, defining aspects (shared with Kind of Physical Object, `domains/defining-aspect.ts`), alternative names, and what it is about by definition, information first as the library stores all its 5620 facts (`NEW > 5620 > subject`, "is by definition information about a"; the roles put the subject first, #102). An untagged model is refused. `PieceOfInformationWriter` writes the Information form's `piece-of-information` payload (#1121): one piece of information as a kind of information, the Gellish way (MDR-002 43): `info > 1726 > kind` per kind through `qualificationFact` (definition split), `subject > R > info` with R under 1273 read with `forwardPhrase`, `carrier > 4996 "is presenter of" > info`; routed by its tag (`ModelType.PIECE_OF_INFORMATION` in both detectors' `simpleTypes`). Its check (`checkPieceOfInformation`) takes kinds by ancestors as Qualify Information does, refuses a name a picked kind already has, takes any individual as subject and individual physical objects as carriers, and refuses "is depicted in" (found by name) until file management exists; no text is only a warning. The legacy `InformationWriter` and `ModelType.INFORMATION` are gone (#1121)

#### Temporal Entity Domain

- **Purpose**: the Create Temporal Entity form (#1126): one point in time or one standalone period in time.
- **Writer**: `TemporalEntityWriter` (`domains/temporal-entity/`) writes the `temporal-entity` payload through `domains/temporal.ts`, as Individual Occurrence's new period and the methods do: a point (`point > 1225 > 550023`, its value's 1726, `point > 5025 > value`) or a period (`period > 1225 > 2064`, 1384 "begins at", 1281 "terminates at"), named from their times, with points and values reused when visible. Routed by its tag (`ModelType.TEMPORAL_ENTITY` in both detectors' `simpleTypes`, and in `MODEL_TYPES_NAMED_BY_ROWS`, since it has no name). Its check needs a point's time and refuses a point the caller can already see, naming it; a period's times are checked with `newPeriodErrors`. The old `PointInTimeWriter`, `PeriodInTimeWriter` and `TemporalCompatibilityService` are gone; the point and period readers stay, for aspect views. Both read a time from the NAME of the point's 5025 value (`msOfTimeValueName`, `foundation/primitives/instancing/time-value.ts`: integer ms, the seed sheets' scientific notation, or an ISO date), never the value's UID (#1226)

#### Date (an instancing primitive)

- **Purpose**: the Create Date form (#1125): one calendar date, a period of one day whose UID is the date itself (`YYYYMMDD`, years 1500–2999).
- **Writer**: `DateWriter` (`foundation/primitives/instancing/date/`) writes the `date` payload as one fact, `YYYYMMDD > 1225 > 550571 date`, named `MM/DD/YYYY`, both definition columns empty. Routed by its tag (`ModelType.DATE` in both detectors' `simpleTypes`, and in `MODEL_TYPES_NAMED_BY_ROWS`, since it has no name). Its check refuses no date, a date that doesn't exist, a year outside 1500–2999, and a date whose UID the caller can already see classified (any kind, through `getDefinitiveFacts`; Archivist errors are reported, not taken for "not there"), naming it as stored. Nothing links a date to the millisecond points (docs/dev/modelling-expressions.md, "Date")

#### Binary Fact (a relational primitive)

- **Purpose**: the Create Binary Fact form (#1124): one fact relating two things, kinds or individuals, with a relation the author picks and the expression they read it with.
- **Writer**: `BinaryFactWriter` (`foundation/primitives/relational/binary-fact/`) writes the `binary-fact` payload as one fact, stored oriented (role 1 on the left): a forward expression (the relation's name or a 6066 phrase) as written, an inverse expression (1986) with the sides swapped and the relation's first forward phrase (`orient`, `relationReadings`). The 13 relations whose library tags are swapped (`SWAPPED_TAGS`, from `@relica/types` `ORIENTATION_EXCEPTIONS`) are written the library's way, occurrence first with the inverse-tagged phrase, and 5138 and its subtypes located first (#1248). The readings table (`relationReadings`, `readingsOf`) lives in `foundation/core/entity/relation-readings.ts`, shared with the readers. Both definition columns empty. Routed by its tag (`ModelType.BINARY_FACT` in both detectors' `simpleTypes`, and in `MODEL_TYPES_NAMED_BY_ROWS`, since it makes nothing new). Its check (`binaryFactErrors`) refuses missing picks, the same thing twice, a pick that isn't a relation, the 1146, 1225, 1726 and 1980 families with all their subtypes (`REFUSED_RELATIONS`, saying where each is made; the names point to Add Name), an expression that isn't the relation's, and a fact with the same relation between the same two things in either position, whatever its phrase; Archivist errors are reported, not taken for "not there" (docs/dev/modelling-expressions.md, "Binary facts")

#### Name (a relational primitive)

- **Purpose**: the Add Name form (#1194): one more name for a kind or individual that already exists.
- **Writer**: `NameWriter` (`foundation/primitives/relational/name/`) writes the `name` payload as one fact on the thing itself, `thing > R > thing`, the name (trimmed) in `lh_object_name`, R one of the 8 naming relations in `NAME_RELATIONS` (synonym 1981, abbreviation 1982, code 1983, noun form 1984, active form 1985, forward phrase 6066, inverse 1986, symbol 5523), each with the library's phrase (1985 its swapped "is an active form of"; 6066 "is a base phrase for" and 1986 "is an inverse phrase for", Gellish 2020's, #17; 5523 "is a symbol for", the typed name being the symbol). Both definition columns empty, approval `proposed`, and a picked language on the fact (`language_uid`, `language`), else Archivist's English. Routed by its tag (`ModelType.NAME` in both detectors' `simpleTypes`, and in `MODEL_TYPES_NAMED_BY_ROWS`: its `name` is the new name, not the model's). Its check (`nameErrors`) refuses a missing pick or name, a relation other than the 8, the thing's own name, a name the thing already has with that relation (ignoring case), a forward phrase or an inverse on anything but a kind of relation, a noun or active form on anything but a kind of occurrence (by `getEntitiesMetadata`), and a language that is neither a value of 910035 natural language nor 589211 international; Archivist errors are reported. Viewfinder's `payloads/name.ts` lists the same 8 for the form, so change both together. Archivist's validation accepts the fact although its lh name is new (docs/dev/modelling-expressions.md, "Alternative names")

### Orchestration Layer

**Purpose**: Coordinates operations across domains

```typescript
// Example orchestration flow
FactOrchestrationService.previewModel(model, visibleCollections):
  1. Detect model type (physical-object, occurrence, etc.)
  2. Validate model structure
  3. Route to appropriate domain writer
  4. Handle temporal primitives if needed
  5. Generate the facts (nothing is written)
  6. Ask Archivist to check them (factCheck, #1105)

FactOrchestrationService.persistFacts(facts, callerScope):
  writes the previewed facts through Archivist
```

### Gateway Layer

**Purpose**: WebSocket API and contract validation

```typescript
// Gateway handles WebSocket messages
@SubscribeMessage(ClarityActions.PREVIEW_MODEL)
handlePreviewModel(client: Socket, data: PreviewModelRequest):
  1. Validate against WebSocket contract
  2. Call orchestration service
  3. Format response per contract
  4. Emit response or error
```

## Temporal Architecture

### Temporal as Primitives (Not Domains)

Temporal entities are **instancing primitives**, not business domains:

```typescript
// Occurrence uses temporal primitives
class OccurrenceWriterService {
  constructor(
    private pointInTime: PointInTimePrimitive,
    private periodInTime: PeriodInTimePrimitive,
  ) {}

  async create(occurrence: OccurrenceModel) {
    // Create occurrence facts
    const occurrenceFacts = this.generateOccurrenceFacts(occurrence);

    // Create temporal primitive if needed
    if (occurrence.temporal_data?.start && occurrence.temporal_data?.end) {
      const period = this.periodInTime.create(
        occurrence.temporal_data.start,
        occurrence.temporal_data.end,
      );
      const temporalFact = this.periodInTime.toFact(period);
      // Link occurrence to temporal primitive
    }
  }
}
```

### Benefits of Primitive Approach

- **Simplicity**: No cross-domain coordination for temporal
- **Reusability**: Any domain can use temporal primitives
- **Clear boundaries**: Temporal logic isolated in primitives
- **Performance**: Direct primitive operations, no routing overhead

## WebSocket API

### Contract-First Design

All WebSocket operations defined in `@relica/websocket-contracts`:

```typescript
// Model reads
ClarityActions.MODEL_GET: 'clarity/model-get'
ClarityActions.MODEL_GET_BATCH: 'clarity/model-get-batch'

// Modelling forms: preview, then submit the payload (checked again here)
ClarityActions.PREVIEW_MODEL: 'modelling/preview'
ClarityActions.SUBMIT_MODEL: 'modelling/submit'
// Writes the facts it is given, unchecked (no form uses it since #1261)
ClarityActions.PERSIST_FACTS: 'modelling/persist-facts'

// Fact operations (Archivist)
FactActions.SUBMIT_FACT: 'fact:submitFact'
FactActions.SUBMIT_BATCH: 'fact:submitBatch'
```

There is no create action: `modelling/create` was a stub that persisted nothing, and #1107 removed it.

### Preview fact check (#1105)

`modelling/preview` answers `{ preview: { modelType, facts, validation, factCheck? }, validation }`. After generating the facts, `FactOrchestrationService.previewModel` asks Archivist what a submit of them would be told (`ArchivistService.checkFacts` → `fact:validateBatch`, nothing written) and attaches it as `preview.factCheck`: `status: "checked" | "unavailable"`, with `validationErrors` indexed into `preview.facts`. Clarity2 copies none of Archivist's checks, and a check that can't run never fails the preview (Archivist still decides at submit). Viewfinder's `useClarity2Modelling` stages the latest preview with the model it came from and offers Submit only while it matches the form and Archivist accepts it; Submit sends the payload and the preview's `key` to `modelling/submit` (#1261).

### Submit (#1261)

`modelling/submit` (Portal `POST /model/submit` and WS `modelling/submit`) writes one payload with Clarity2 deciding: `handleSubmitModel` runs the same checks before the writers as preview (payload shape, `ModelValidator`, one `precheck` helper), then `FactOrchestrationService.submitModel` previews it again and refuses, writing nothing, through `refusalOf` (`orchestration/submit-gate.ts`): the payload's own errors, no facts, or Archivist's dry run rejecting a fact (`describeBatchRejection`'s lines; `unavailable` doesn't refuse, Archivist checks again at write). It also refuses a `previewKey` that no longer matches (a preview's `key` is `factsKey`, a hash of its facts, so a renamed thing changes it), a model no writer handles (never stub facts), and a disconnected Archivist (its client would queue the write and send it after Portal stopped waiting). Otherwise the facts go to Archivist as one batch, author = the session's username, a fact with no collection given the caller's default. Every outcome is data (`SubmitModelResult`: `written`, `refused` with `reasons`, `uncertain` when the write timed out and may have happened); only Archivist's denial of the caller is an error. Session commit (#1163) refuses through the same `refusalOf`, so it too refuses before writing when the dry run rejects a fact.

### Form payloads (#1106)

A Modelling form's model travels from Viewfinder's mapper to the Clarity2 writer with a shared shape: one strict zod schema per form in `@relica/types` `src/modelling/`, keyed by its `modelType` tag in `MODELLING_PAYLOAD_SCHEMAS` (`PayloadOf<K>`, `ModellingPayload`). Adopted so far: `kind-of-aspect`, `kind-of-physical-object` (#1110), `kind-of-role` (#1112), `kind-of-relation` (#1113), `kind-of-occurrence` (#1114), `kind-of-state` (#1115), `kind-of-information` (#1116), `qualify-aspect` (#1122), `qualify-information` (#1123), `individual-aspect` (#1118), `individual-physical-object` (#1117), `individual-occurrence` (#1119), `piece-of-information` (#1121), `temporal-entity` (#1126), `individual-state` (#1120), `date` (#1125), `binary-fact` (#1124), `name` (#1194). That is every Modelling form: the last without a payload, Classify Individual, was removed in #1127.

- **Clarity2 refuses a mismatch.** `payloadShapeErrors` (`write.handlers.ts`) runs `checkModellingPayload` on preview, before `ModelValidator`. A model whose tag names a schema but doesn't match it (unknown, missing or mistyped field) gets a validation error naming each field. A tag without a schema is left alone. It's keyed on the tag, never on detection: a model is checked against the schema its tag names, whatever it is detected as.
- **Shape only.** Schemas check names and types. What a form must fill in belongs to the form's content checks (next point).
- **Content checks reach the form (#1110).** The preview carries Clarity2's verdict in `preview.validation`. The form lists the errors and Submit stays shut until they're fixed (every Viewfinder form has a payload since #1127, so Viewfinder no longer ignores any verdict).
  - A writer whose checks need Archivist (a pick's category, say) implements `checkModel(model, { visibleCollections })`, which the preview calls instead of `validateModel`.
  - Keep the rules a pure function in the domain validator (`PhysicalObjectValidator.checkKindOfPhysicalObject`, `AspectValidator.checkKindOfAspect`, `RoleValidator.checkKindOfRole`, `RelationValidator.checkKindOfRelation`, `OccurrenceValidator.checkKindOfOccurrence`, `StateValidator.checkKindOfState`, `InformationValidator.checkKindOfInformation`, `AspectValidator.checkQualifyAspect`, `InformationValidator.checkQualifyInformation`, `AspectValidator.checkIndividualAspect`, `InformationValidator.checkPieceOfInformation`), fed by one scoped `ArchivistService.getEntitiesMetadata` call and the names from `NameReader.resolveNames`. Kind of Relation's also gets the roles each supertype passes down (`getRequiredRoleKinds`) and each picked role's ancestors (`getAncestors`); Qualify Information's gets the pick's ancestors.
  - `warnings` are shown on the form but never hold Submit back; only `errors` do (#1113).
  - A model with no payload tag is refused: each writer's `validateModel` names the payload to send, and its `generateFacts` throws (#1247; `domains/__tests__/untagged-models.spec.ts`). Nothing checks write input against the quintessential read schemas any more. Adopting a payload means giving the writer `checkModel` for it (Kind of Aspect's since #1111, Kind of Role's since #1112, Kind of Relation's since #1113, Kind of Occurrence's since #1114, Kind of State's since #1115, Kind of Information's since #1116, Qualify Aspect's since #1122, Qualify Information's since #1123, Individual Aspect's since #1118, Individual Physical Object's since #1117, Information's since #1121, Create Temporal Entity's since #1126, Individual State's since #1120, Create Date's since #1125, Create Binary Fact's since #1124, Add Name's since #1194).
- **Writers read adopted payloads as typed** (`AspectWriter.kindOfAspectFacts`); the tag alone routes them there, since the handler has already checked the shape.
- **The kind writers share `domains/kind-definition.ts`**: the library's definition split (`definitionOf`: partial = the "that …" clause, full = "is a/an <supertype> " + it), `article`, and the temp-UID budget (`MAX_TEMP_UID`).
- **A new value of a kind is written and checked in `domains/qualification.ts`** (#1122): `qualificationFact` (`value > 1726 > kind`, definition split) and `newValueErrors` (empty, repeated, the kind's own name, a name the kind has). Kind of Aspect's values, the defining aspects' new values, Qualify Aspect, Qualify Information (#1123) and Information (#1121, a piece of information is a value of its kinds) use it. The two Qualify writers also share `newValueFacts` (a payload's rows as facts) and `lookUpQualifiedKind`, whose rule says which picks a form takes: a category (Qualify Aspect: `aspect`) or everything under a root kind (Qualify Information: 970002), and `takesPick` applies it.
- **An aspect of an individual is written and checked in `domains/individual-aspect.ts`** (#1118; and Individual Physical Object's aspect rows since #1117): `individualAspectFacts`, `resolveAspectValue` (a picked quality, a new one, or a number by its `#` UID from the text as written, its 1726 to the kind its writing gives only when the caller sees none, #31; a form gives new qualities their temporary UIDs through `NewValueUid`) (classification, possession, a new quality or number, the value), `lookUpAspectPicks` (one metadata call; then only what the checks need: the kind's ancestors and the quality's kinds for a picked quality, the kind's values for a new one, the unit's ancestors for a unit) and `aspectErrors` (the owner is optional there, for #1117's rows). An individual form's aspect rows (Individual Physical Object, Individual State #1120) go through `aspectRowPicks`, `aspectRowFacts` (each row a new aspect of the form's individual, then its new value, from the caller's `take`; a new value two rows share is added once), `lookUpAspectRows` and `aspectRowErrors` ("Aspect <n>: …", names required and not repeated). `ArchivistService.getValueKinds` says what a quality or a number is a value of. Every individual's classification goes through `domains/individual.ts` (`classificationFact`: a description in both columns, or none), which also holds the individuals' alternative names (`altNameFacts`, used by Individual Occurrence) and the pick checks the individual forms share (`individualKindProblem`, `individualProblem`, `repeats`).
- **Points and periods are written in `domains/temporal.ts`** (#1119; Create Temporal Entity reuses it, #1126, and Individual State #1120 will): `resolvePoint` reuses a point named "<ms>·<time-in-ms UID>" visible to the caller (`ArchivistService.findIndividualByName`), else takes a temporary UID and reuses or adds its value "<ms>"; `pointFacts`, `periodFacts` ("period·<start>", 1384 "begins at", 1281 "terminates at"), `findTimeInMsKind` (by name under 4690, `findSubtypeByName`: Relica minted that kind, so its UID differs per environment) and `newPeriodErrors`.
- **A picked relation reads with `forwardPhrase`** (`domains/forward-phrase.ts`, #1117, shared since #1119): its first forward phrase (6066 since #17, lowest fact UID), else its name; since #1248 read from the relation's readings (`phraseFrom(readings, 1)`), so a swapped-tag relation gets its role-1-first phrase. A form that takes a relation from a picker uses it, so the same relation is always stored under the same text.
- **Defining aspects are written and checked in `domains/defining-aspect.ts`** (Kind of Physical Object, Kind of Occurrence #1114, Kind of State #1115 and Kind of Information #1116): the possessed-aspect facts, the supertype's 5652, a new value's 1726, and their checks (`definingAspectErrors`). Change them there, so the forms can't drift. They are read in `domains/kind-grants.ts` (`definingAspectsOf`, `grantsOf`, `nearestFirstOf`; the physical-object and state kind readers, #1201, #1155).
- **The collection travels as `meta.collection {uid, name}`.** `meta` holds what applies to every fact the form writes.
- **What a writer emits is fixed by [`docs/dev/modelling-expressions.md`](../../docs/dev/modelling-expressions.md) (#1108).** It gives the exact triple, relation UID and orientation for each construct, and the graph methods write the same ones ([MDR-002](../../docs/dev/MDR/MDR-002-canonical-fact-expressions.md)). The table also lists each form's known differences and the issue that fixes them.

### Message Flow

```
Client → Portal → Clarity2 Gateway → Orchestration → Domain → Foundation → Archivist
                     ↑                                              ↓
                     └──────────── Response ←──────────────────────┘
```

## Modelling Sessions (#1157, ADR-028)

A person defines one new concept step by step; child procedures define what it needs along the way. Code: `src/workflow/`; lifecycle: `src/workflow/WRITE_PATH_SEMANTICS.md`.

| Piece           | File                                     | What it does                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Procedures      | `workflow/session/procedures/*.steps.ts` | DNKPO, DNKA, DNKR, DNKRel, DNKO: steps whose fields fill a #1106 payload (`payloadPath`)                                                                                                                                                                                      |
| Statechart      | `session-machine.ts`                     | SCION: running → pending_commit → committed / aborted; frame logic in the transitions                                                                                                                                                                                         |
| Runtime         | `modelling-runtime.ts`                   | init / apply / get / list / commit / abort, owner-only, one request per session at a time                                                                                                                                                                                     |
| Store           | `session-store.ts`                       | Sessions as plain data, 24 h idle expiry: `FileSessionStore` (one JSON file each in `RELICA_CLARITY2_SESSION_DIR`, default `<tmpdir>/relica-clarity2-sessions`; survives restarts, one process only) in the service, `InMemorySessionStore` in tests; Aperture store is #106 |
| Drafts          | `draft-model-session.ts`                 | A child's new kind; pruned when nothing refers to it                                                                                                                                                                                                                          |
| Payloads        | `payload-builder.ts`                     | A frame's fields as its payload                                                                                                                                                                                                                                               |
| Commit boundary | `materialize.ts`                         | Draft markers → temps, children first, one batch, through the forms' writers                                                                                                                                                                                                    |
| Draft scope     | `foundation/core/drafts/draft-scope.ts`  | Names and categories of drafts for the writers' lookups                                                                                                                                                                                                                       |
| Suggestions     | `semantic-query.service.ts`              | Named queries (discriminating aspects, roles of the supertypes), scoped                                                                                                                                                                                                       |

**Rules**

- A session writes only through the forms' writers (`FactOrchestrationService.writeModel`); never add fact patterns to a procedure. `procedure-specs.spec.ts` builds every procedure's payload with every field filled and parses it with the strict payload schema.
- Every read takes the caller's read context from Portal; `ArchivistKGDelegate` queries nothing with an empty scope (#990).
- Every session request carries the caller Portal described from the session (`actor`, `readContext`). Clarity2 trusts it and never takes either from the client: Portal is the only way in, and Clarity2's gateway has no authentication of its own. A request without one is refused.
- A new lookup a writer makes on an entity must consult the draft scope (`draftAt`, `withoutDrafts`), or a session's draft reads as unknown.
- Adding a procedure: a `ProcedureDefinition` in `procedures/`, registered in `procedures/index.ts`, on an existing payload type; the contract spec covers it.

## Development Patterns

### Adding New Domain

1. Create domain directory structure:

```bash
mkdir -p src/domains/new-domain/{shared,definition,knowledge,requirements}
```

2. Implement readers and writers:

```typescript
// definition/new-domain-reader.service.ts
@Injectable()
export class NewDomainReaderService {
  constructor(private archivist: ArchivistService) {}
  // Implementation
}
```

3. Register in domains.module.ts
4. Add orchestration routing
5. Create gateway handlers
6. Add tests

### Adding a form payload (#1106)

Each Modelling form issue in #1100 moves its form onto a shared payload:

1. **`@relica/types`:**
   - Add `src/modelling/<form>.ts` with a `z.strictObject` whose `modelType` is a literal, plus `meta: ModellingMetaSchema`, and register it in `MODELLING_PAYLOAD_SCHEMAS`.
   - Add cases to `__type-tests__/payloads.ts`.
   - Run `yarn workspace @relica/types type-check`, then `yarn workspace @relica/types build`.
2. **Viewfinder:**
   - Add `pages/Modelling/payloads/<form>.ts` with the form values type, `initialValues` and `toPayload`, and an entry in `FORM_PAYLOADS` (it fails to compile until there is one). List any field the payload deliberately doesn't carry in `notSent`, with the reason.
   - Add a filled-in sample to `payloads.test.ts` `FILLED`.
   - The form uses the initial values and its values type. `useClarity2Modelling("<modelType>")` then types its handlers, and the form's case leaves `legacyFormToModel`.
   - The form passes the hook's `validation` to `PreviewCheckNote`, so Clarity2's verdict shows next to Archivist's.
3. **Clarity2:** the writer takes `PayloadOf<"<modelType>">` on a typed path (no `as any`). A payload with no `nature`/`category` (the Qualify forms) is detected by its tag: add it to the `ModelType` enum and both detectors' `simpleTypes`, and, if it names no entity of its own, to `MODEL_TYPES_NAMED_BY_ROWS` (`types/fact-generation.types.ts`), or the gateway's "Model must have a name" rule refuses every preview. Add a spec pinning the facts, with a `@ts-expect-error` misspelt payload. If the writer's other model type is `any` (the quintessential types are), give the untyped branch a real type (`PhysicalObjectWriter`'s `UntaggedModel`) or the misspelt payload still compiles. Give the form its content checks (see "Content checks reach the form"). The facts it pins are the ones in `docs/dev/modelling-expressions.md`; update the table's form column when a form's difference is fixed.
4. **Restart:** Clarity2, Portal and Viewfinder read the built `@relica/types`, so restart them after the build (nest doesn't watch `node_modules`).

### Using Temporal Primitives

```typescript
// Any domain can use temporal primitives
import {
  PointInTimePrimitive,
  PeriodInTimePrimitive,
} from "@foundation/primitives/instancing";

// Create instant
const meeting = this.pointInTime.create("2025-01-14T10:00:00Z");

// Create duration
const sprint = this.periodInTime.create(
  "2025-01-14T00:00:00Z",
  "2025-01-28T00:00:00Z",
);

// Convert to facts
const meetingFact = this.pointInTime.toFact(meeting);
const sprintFact = this.periodInTime.toFact(sprint);
```

## Testing Strategy

### Test Organization

```
test/
├── unit/           # Isolated component tests
├── integration/    # Cross-service integration
└── e2e/           # Full workflow tests
```

### Coverage Requirements

- Unit tests: >90% coverage per domain
- Integration: All orchestration paths
- E2E: Critical user workflows

### Temporal Testing Focus

- Primitive operations (create, validate, toFact)
- Domain integration (occurrence + temporal)
- No cross-temporal domain complexity (simplified)

## Configuration

### Environment Variables

```bash
CLARITY2_PORT=3007
ARCHIVIST_HOST=localhost
ARCHIVIST_PORT=3000
NODE_ENV=development
LOG_LEVEL=debug
```

Clarity2 listens on `127.0.0.1`, unless `CLARITY2_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf` in `@relica/websocket-contracts`, #95). It authenticates no caller.

### Service Dependencies

- **Runtime**: Archivist service must be running
- **Development**: Docker containers for databases
- **Testing**: Mock Archivist for unit tests

## Troubleshooting

### Common Issues

| Issue                       | Solution                                       |
| --------------------------- | ---------------------------------------------- |
| WebSocket connection failed | Check Archivist is running on port 3000        |
| Temporal validation errors  | Verify timestamp formats (ISO 8601)            |
| Domain not found            | Check domain registration in domains.module.ts |
| Contract validation failed  | Update @relica/websocket-contracts version     |

### Debug Patterns

```typescript
// Enable detailed logging
@Injectable()
export class DomainService {
  private readonly logger = new Logger(DomainService.name);

  async operation() {
    this.logger.debug("Input", { data });
    // ... operation
    this.logger.debug("Output", { result });
  }
}
```

## Performance Considerations

### Optimization Points

- **Primitive caching**: Reuse temporal primitive instances
- **Batch operations**: Use fact batching for multiple entities
- **Lazy loading**: Load domain services on demand
- **Connection pooling**: Reuse WebSocket connections

### Benchmarks

- Point-in-time creation: <10ms
- Period-in-time creation: <10ms
- Occurrence with temporal: <50ms
- Model retrieval: <30ms
- Batch operations: Linear scaling

## Migration Notes

### From Old Clarity Structure

1. Temporal services → Temporal primitives
2. Service modules → Domain modules
3. Direct routing → Orchestration pattern
4. Mixed concerns → Clear domain boundaries

### Backward Compatibility

- Legacy endpoints maintained in gateway
- Model retrieval service for compatibility
- Validation service wraps domain validators

## Future Enhancements

### Planned Features

- Knowledge order implementation per domain
- Requirements order for each domain
- Advanced temporal reasoning
- Graph-based model traversal
- Caching layer for frequent queries

### Architecture Evolution

- Event sourcing for model changes
- CQRS for read/write separation
- GraphQL gateway option
- Microservice extraction readiness

---

_Last Updated: 2025-01-14_  
_Architecture: Domains-First with Primitive-Based Temporals_  
_Version: 2.0.0_
