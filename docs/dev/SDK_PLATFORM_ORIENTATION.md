# Systema Relica Platform Orientation for SDK Development

This document provides essential context about the Systema Relica platform for LLM-assisted SDK development. It describes the actual architecture, APIs, and data model to enable accurate SDK planning.

---

## 1. Critical Corrections to SDK Planning Assumptions

The SDK planning document assumes a REST-based `/expressions:query` and `/expressions:assert` API pattern. **This is not how Systema Relica works.** Here are the key corrections:

| Assumption | Reality |
|------------|---------|
| REST `/expressions:query` endpoint | **No such endpoint exists.** Query is via WebSocket actions or specific REST endpoints |
| REST `/expressions:assert` endpoint | **No such endpoint exists.** Mutations use WebSocket actions like `facts/submit-fact` or REST `/fact/relate` |
| Generic "expression" primitives | **Portal routes to domain-specific operations** on Archivist, Clarity, and other services |
| Relation type UIDs as placeholders | **Real UIDs exist** - see Section 4 for actual values |
| Intention field (statement/knowledge/requirement) | **Not implemented.** Facts have `approval_status` field instead |

---

## 2. Actual Platform Architecture

```
Consumer App
    ↓
[SDK would go here]
    ↓
┌─────────────────────────────────────────────────────────┐
│                    Portal (port 2204)                   │
│   • WebSocket Gateway (primary)                         │
│   • REST Controllers (secondary)                        │
│   • JWT Authentication                                  │
└─────────────────────────────────────────────────────────┘
    │
    ├──→ Archivist (port 3000) - Knowledge graph & fact storage
    │       • PostgreSQL facts table
    │       • Redis cache for hierarchies
    │
    ├──→ Clarity (port 3001) - Semantic object mapping
    │       • Entity name/definition resolution
    │       • Model transformations
    │
    ├──→ Aperture (port 3003) - Environment management
    │       • User environments
    │       • Selection state
    │
    └──→ Other services (NOUS, Prism, Shutter)
```

### Communication Patterns

**Primary: WebSocket** - Used for most operations
```typescript
// Client connects to Portal WebSocket
socket.emit('facts/submit-fact', {
  lh_object_uid: 123,
  rel_type_uid: 1146,
  rh_object_uid: 456,
  // ... other fact properties
});
```

**Secondary: REST** - Used for specific operations
```typescript
// HTTP endpoints for stateless operations
POST /fact/relate
POST /fact/submit-batch
GET /model/:uid
POST /model/pull
```

---

## 3. The Fact Model - Core Data Structure

All knowledge in Systema Relica is stored as **facts** - semantic triples with rich metadata.

### Fact Interface (Complete)

```typescript
interface Fact {
  // === REQUIRED: The Core Triple ===
  fact_uid: number;           // Unique identifier for this fact
  lh_object_uid: number;      // Left-hand (subject) entity UID
  rel_type_uid: number;       // Relation type (predicate) UID
  rh_object_uid: number;      // Right-hand (object) entity UID

  // === DENORMALIZED NAMES (for query performance) ===
  lh_object_name?: string;    // Subject entity name
  rel_type_name?: string;     // Relation name
  rh_object_name?: string;    // Object entity name

  // === SEMANTIC CONTEXT ===
  lh_context_uid?: number;    // Context for left-hand entity
  lh_context_name?: string;
  rh_context_uid?: number;    // Context for right-hand entity (not commonly used)

  // === ROLE SEMANTICS ===
  lh_role_uid?: number;       // Role the subject plays
  lh_role_name?: string;
  rh_role_uid?: number;       // Role the object plays
  rh_role_name?: string;

  // === CARDINALITY CONSTRAINTS ===
  lh_cardinalities?: string;  // e.g., "1..1", "0..*"
  rh_cardinalities?: string;

  // === DEFINITIONS ===
  partial_definition?: string; // Short description
  full_definition?: string;    // Complete definition
  remarks?: string;            // Additional notes

  // === COLLECTION/DOMAIN ===
  collection_uid?: number;     // Which collection this belongs to
  collection_name?: string;

  // === LANGUAGE ===
  language_uid?: number;       // Default: 910036 (English)
  language?: string;

  // === MEASUREMENT (for quantified aspects) ===
  uom_uid?: number;            // Unit of Measure UID
  uom_name?: string;

  // === METADATA ===
  author?: string;             // Creator of the fact
  reference?: string;          // Source reference
  approval_status?: string;    // 'proposed', 'accepted', etc.
  sequence?: number;           // Ordering in sequences
  intention?: string;          // Purpose (rarely used)

  // === TEMPORAL ===
  effective_from?: string;     // When fact became effective
  latest_update?: string;      // Last modification
  successor_uid?: number;      // If superseded, points to replacement

  // === VALIDITY ===
  validity_context_uid?: number;   // Context where fact is valid
  validity_context_name?: string;

  // === SYSTEM FIELDS ===
  created_at?: string;         // Database record creation
  updated_at?: string;         // Database record update
}
```

### PostgreSQL Storage Schema

```sql
CREATE TABLE public.facts (
    fact_uid BIGINT PRIMARY KEY,

    -- Core triple
    lh_object_uid BIGINT NOT NULL,
    rel_type_uid BIGINT NOT NULL,
    rh_object_uid BIGINT NOT NULL,

    -- Denormalized names
    lh_object_name VARCHAR(500),
    rel_type_name VARCHAR(500),
    rh_object_name VARCHAR(500),

    -- Context and roles
    lh_context_uid BIGINT,
    lh_context_name VARCHAR(500),
    lh_role_uid BIGINT,
    lh_role_name VARCHAR(500),
    rh_role_uid BIGINT,
    rh_role_name VARCHAR(500),

    -- Cardinalities
    lh_cardinalities VARCHAR(50),
    rh_cardinalities VARCHAR(50),

    -- Language and collection
    language_uid BIGINT,
    language VARCHAR(50),
    collection_uid BIGINT,
    collection_name VARCHAR(500),

    -- Definitions
    partial_definition TEXT,
    full_definition TEXT,

    -- Temporal
    effective_from DATE,
    latest_update DATE,

    -- Metadata
    sequence INTEGER,
    uom_uid BIGINT,
    uom_name VARCHAR(500),
    remarks TEXT,
    approval_status VARCHAR(100),
    successor_uid BIGINT,
    author VARCHAR(255),
    reference VARCHAR(500),
    validity_context_uid BIGINT,
    validity_context_name VARCHAR(500),
    intention VARCHAR(500),

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Critical indexes
CREATE INDEX idx_facts_lh_uid ON facts(lh_object_uid);
CREATE INDEX idx_facts_rh_uid ON facts(rh_object_uid);
CREATE INDEX idx_facts_rel_type ON facts(rel_type_uid);
CREATE INDEX idx_facts_collection ON facts(collection_uid);
CREATE INDEX idx_facts_triple ON facts(lh_object_uid, rel_type_uid, rh_object_uid);
```

### Key Design Decisions

1. **Entities are defined by facts** - There's no separate "entities" table. An entity exists because facts reference it.
2. **Denormalized names** - Entity names are stored in facts for query performance (avoids joins).
3. **Temporary UIDs** - New entities get temporary UIDs (1-99) during creation, resolved to permanent UIDs (100+) on persistence.

---

## 4. Semantic Primitives - Actual Relation Type UIDs

These are the **real, implemented** relation type UIDs in Systema Relica:

### Core Hierarchy Relations

| UID | Name | Purpose |
|-----|------|---------|
| **1146** | is a specialization of | Kind-to-Kind subtype relationship |
| **1225** | is classified as | Individual-to-Kind classification |
| **730000** | anything | Root of all hierarchies |

### Entity Definition

| UID | Name | Purpose |
|-----|------|---------|
| **1225** | is | Entity definition/naming (definitive fact) |
| **1981** | is a synonym of | Alternative name relationship |
| **6066** | is a base phrase for | A relation's forward reading phrase (Gellish 2020; 1981 on 2012) |
| **1986** | inverse phrase | Bidirectional relation semantics |

### Aspect Relations

| UID | Name | Purpose |
|-----|------|---------|
| **1727** | has aspect / has property | Individual possesses aspect |
| **2069** | conceptual possession of aspect | Kind defines possible aspects |
| **2850** | is an aspect of | Aspect belongs to entity |
| **2044** | is quantified as | Numerical quantification |

### Role Relations

| UID | Name | Purpose |
|-----|------|---------|
| **5944** | has by definition as first role a | First role in relation (Gellish 2020; 2012: 4731) |
| **5945** | has by definition as second role a | Second role in relation (Gellish 2020; 2012: 4733) |
| **5343** | can by definition possibly play a role as a | Kind capable of playing the role, player first; the library stores it role first ("is by definition a role of a"). Subtypes 5817, 5847, 5849 count too (2012: 4714) |

### Occurrence Relations

| UID | Name | Purpose |
|-----|------|---------|
| **4767** | is involved in | Participation in occurrence |
| **5052** | is related to | General hierarchical relation |

### Other Important UIDs

| UID | Name | Purpose |
|-----|------|---------|
| **4902** | conceptual compliance | Compliance relationship |
| **4703** | has qualification | Qualification relationship |
| **5091** | can be a realization of | Conceptual to realized link |

---

## 5. Entity Nature and Categories

Every entity in Systema Relica has two orthogonal classifications:

### Nature (How it exists)

| Nature | Description |
|--------|-------------|
| **kind** | A type/class that defines a category (e.g., "Car", "Person") |
| **individual** | A specific instance of a kind (e.g., "John's Car", "John Smith") |
| **qualification** | A specific variant or qualification |

### Category (What domain)

| Category | Description | Examples |
|----------|-------------|----------|
| **physical-object** | Concrete things with location in space | Car, Building, Person |
| **aspect** | Properties or qualities | Color, Weight, Temperature |
| **role** | Functions or responsibilities | Driver, Employee, Owner |
| **relation** | Relationships between things | Connection, Composition |
| **occurrence** | Events or happenings | Meeting, Accident, Repair |
| **state** | Conditions or statuses | Operational, Under-maintenance |
| **anything** | Universal root (UID 730000) | - |

### How Classification Works

```
Individual Entity ──(rel_type: 1225)──→ Kind Entity ──(rel_type: 1146)──→ Parent Kind
     "John"           is-classified-as    "Person"    is-specialization-of  "Living Being"
```

---

## 6. Specialization Hierarchy (Taxonomy)

The specialization hierarchy is **the** organizing principle in Gellish/Relica.

### How It Works

1. **Facts define hierarchy**: `(ChildKind, rel:1146, ParentKind)` creates parent-child type relationship
2. **Classification inherits**: When an individual is classified as a kind, it inherits from that kind's ancestors
3. **Cone operations**: "Subtypes cone" = all descendants; "Specialization hierarchy" = all ancestors

### Example Hierarchy

```
anything (730000)
└── physical object
    └── vehicle
        └── car
            ├── sedan
            └── SUV
```

Expressed as facts:
```
(car, 1146, vehicle)
(sedan, 1146, car)
(SUV, 1146, car)
(vehicle, 1146, physical object)
```

### Operations Available

| Operation | What It Does |
|-----------|--------------|
| `getSpecializationHierarchy(uid)` | Returns ancestors from specific → general |
| `getSupertypes(uid)` | Direct parent kinds only |
| `getSubtypes(uid)` | Direct child kinds only |
| `getSubtypesCone(uid)` | All descendants recursively |
| `getClassified(uid)` | All individuals classified under this kind |

---

## 7. Portal API - What Actually Exists

### REST Endpoints (Selected Key Ones)

#### Fact Operations

```
POST /fact/relate
Request:
{
  lh_object_uid: number;      // Required
  rel_type_uid: number;       // Required
  rh_object_uid: number;      // Required
  partial_definition?: string;
  full_definition?: string;
  collection_uid?: number;
  collection_name?: string;
  lh_context_uid?: number;
  rh_context_uid?: number;
  lh_role_uid?: number;
  rh_role_uid?: number;
  lh_cardinalities?: string;
  rh_cardinalities?: string;
  uom_uid?: number;
  uom_name?: string;
  effective_from?: string;
  latest_update?: string;
  validity_context_uid?: number;
  author?: string;
  reference?: string;
  approval_status?: string;
  remarks?: string;
}
Response: Fact

POST /fact/unrelate
Request: { lh_object_uid, rel_type_uid, rh_object_uid }
Response: { success, fact_uid, message }

POST /fact/submit-batch
Request: { facts: Fact[] }
Response: { facts: Fact[] }
```

#### Model Operations (Pull/Push)

```
GET /model/:uid
Response: SemanticModel (auto-detects entity type)

POST /model/pull
Request: { rootUid: number, spec: PullSpec }
Response: { _uid, ...shaped data, _taxonomy? }

POST /model/scaffold
Request: { spec: PullSpec, payload: object }
Response: { object, facts: FactDraft[] }

POST /model/persist
Request: { drafts: FactDraft[] }
Response: { created: Fact[], updated: Fact[], failed: [] }
403 when a draft may not be written: a new fact outside your collections
(#1102), or an existing fact stored outside them, or moved there (#1051);
only admins change or make global facts. Nothing is written then.

POST /model/preview
Request: { model: { ...payload, modelType } }
Response: { modelType, facts, validation, factCheck?, key }

POST /model/submit   (#1261)
Request: { model: { ...payload, modelType }, previewKey?: string }
Response (201, read `outcome`):
  { outcome: "written", preview, facts, factIds }
  | { outcome: "refused", reasons: string[], message }
  | { outcome: "uncertain", message }   // may have been written: look before retrying
```

#### Hierarchy Operations

```
GET /fact/classified?uid=<id>&recursive=<bool>
GET /fact/subtypes?uid=<id>
GET /fact/subtypes-cone?uid=<id>
GET /fact/related-subtypes-cone?lh_object_uid=<id>&rel_type_uid=<id>
GET /entities/specialization-hierarchy/:uid
```

#### Search

```
GET /generalSearch/text?searchTerm=<term>&collectionUID=<id>&page=<n>&pageSize=<n>
GET /generalSearch/uid?uid=<id>
```

### WebSocket Actions (Selected Key Ones)

#### Fact Actions (facts/*)

```typescript
// Actions the client can emit
'facts/submit-fact'      // Create validated fact
'facts/submit-batch'     // Create batch of facts
'facts/create'           // Create fact without validation
'facts/update'           // Update existing fact
'facts/get'              // Get fact by UID
'facts/validate'         // Validate fact structure

// Events broadcast to clients
'fact:created'           // Fact was created
'fact:updated'           // Fact was updated
'fact:deleted'           // Fact was deleted
```

#### User Actions (user:*)

```typescript
'user:loadEntity'               // Load entity with environment context
'user:loadEntities'             // Load multiple entities
'user:unloadEntity'             // Unload entity
'user:executeQuery'             // Execute Gellish query
'user:executeSearch'            // Full-text search
'user:loadSpecializationHierarchy'  // Load and cache hierarchy
'user:loadSubtypesCone'         // Load subtype cone
'user:loadAllRelatedFacts'      // Load all facts for entity
```

#### Clarity Actions (clarity/*)

```typescript
'clarity/name-get'              // Get entity name
'clarity/name-get-batch'        // Get multiple names
'clarity/definition-get'        // Get entity definition
'clarity/definition-get-batch'  // Get multiple definitions
'clarity/pull-fetch'            // Execute Pull specification
'clarity/create-model'          // Create semantic model
```

---

## 8. Pull System - Fetching Shaped Data

The Pull system allows fetching entities with a custom shape (schema). This is a key capability.

### Pull Specification Structure

```typescript
interface PullSpec {
  // Root type constraint (optional)
  _type?: [relationUid, typeUid];  // e.g., [1225, personTypeUid]

  // Scalar field extraction
  fieldName: { _field: 'lh_object_name' | 'rh_object_name' | 'partial_definition' | ... };

  // Related entity traversal
  relationName: {
    _via: number;              // Relation type UID to traverse
    _reverse?: boolean;        // Traverse in reverse direction
    _array?: boolean;          // Return array of results
    _type?: [relUid, typeUid]; // Filter by type
    // Nested structure (recursive)
    nestedField: { _field: 'rh_object_name' }
  };
}
```

### Pull Example

```typescript
// Fetch a person with their addresses
const spec = {
  name: { _field: 'lh_object_name' },
  definition: { _field: 'partial_definition' },
  addresses: {
    _via: 1727,           // has-property relation
    _array: true,
    _type: [1225, ADDRESS_TYPE_UID],  // Filter to addresses only
    street: { _field: 'rh_object_name' },
    city: {
      _via: 1727,         // Nested: address has city
      _field: 'rh_object_name'
    }
  }
};

const result = await fetch('/model/pull', {
  method: 'POST',
  body: JSON.stringify({ rootUid: personUid, spec })
});

// Returns:
{
  _uid: 12345,
  name: "John Smith",
  definition: "A person who...",
  addresses: [
    { _uid: 67890, street: "123 Main St", city: "Boston" },
    { _uid: 67891, street: "456 Oak Ave", city: "Cambridge" }
  ],
  _taxonomy: { nature: "individual", category: "physical-object", ... }
}
```

### Pull Features

- **Lazy loading**: Only queries for fields in the spec
- **Type discrimination**: `_type` filters results by classification
- **Bidirectional traversal**: `_reverse` follows relations backward
- **Cycle prevention**: Internal path tracking prevents infinite loops
- **Depth limiting**: Configurable max traversal depth

---

## 9. Push System - Transforming Objects to Facts

The Push system is the inverse of Pull - it transforms domain objects into facts.

### Two-Phase Process

#### Phase 1: Scaffold (Plan without persisting)

```typescript
const spec = {
  _type: [1225, PERSON_TYPE],
  name: { _field: 'lh_object_name' },
  address: {
    _via: 1727,
    street: { _field: 'rh_object_name' }
  }
};

const object = {
  _uid: 1,                    // Temporary UID (1-99 = new)
  name: { value: 'John' },
  address: {
    _uid: 2,                  // Another temporary UID
    street: { value: '123 Main St' }
  }
};

const result = await fetch('/model/scaffold', {
  method: 'POST',
  body: JSON.stringify({ spec, payload: object })
});

// Returns planned facts without persisting
{
  object: { ... },
  facts: [
    { fact_uid: null, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: PERSON_TYPE, isNew: true },
    { fact_uid: null, lh_object_uid: 1, rel_type_uid: 1727, rh_object_uid: 2, isNew: true },
    // ...
  ]
}
```

#### Phase 2: Persist (Write to database)

```typescript
const persisted = await fetch('/model/persist', {
  method: 'POST',
  body: JSON.stringify({ drafts: result.facts })
});

// Returns:
{
  created: [ /* newly created facts with real UIDs */ ],
  updated: [ /* updated existing facts */ ],
  failed: [ /* any failures */ ]
}
```

### UID Lifecycle

1. **Placeholder (1-99)**: Client assigns temporary UIDs during object construction
2. **Allocation**: `prepareDraftsForPersist()` allocates real UIDs from UIDService
3. **Persistence**: Facts are created (new) or upserted (existing)

---

## 10. What the SDK Should Build On

### Use These Existing Capabilities

| Capability | How to Access |
|------------|---------------|
| Create facts | `POST /fact/relate` or WebSocket `facts/submit-fact` |
| Delete facts | `POST /fact/unrelate` or WebSocket `facts/delete` |
| Batch create | `POST /fact/submit-batch` |
| Fetch shaped data | `POST /model/pull` |
| Transform objects to facts | `POST /model/scaffold` → `POST /model/persist` |
| Get hierarchy | `GET /entities/specialization-hierarchy/:uid` |
| Get subtypes | `GET /fact/subtypes-cone?uid=<id>` |
| Search | `GET /generalSearch/text?searchTerm=...` |

### What Doesn't Exist (SDK Must Provide)

| SDK Planning Assumption | Reality |
|------------------------|---------|
| `sdk.physicalObjects.connect()` | No domain-specific facades exist - SDK must build these |
| `sdk.aspects.createPropertyKind()` | Generic fact creation only - SDK interprets semantics |
| `sdk.occurrences.addParticipant()` | Involvement facts must be constructed manually |
| `sdk.states.transition()` | State change logic not implemented - SDK must orchestrate |

### Architecture Recommendation for SDK

```
Consumer App
    ↓
SDK (domain facades)
    ├── physicalObjects.connect()  → constructs: (A, CONNECTED_TO, B) fact
    ├── aspects.addProperty()      → constructs: (obj, HAS_ASPECT, aspect) + (aspect, CLASSIFIED_AS, type)
    ├── states.enter()             → constructs: (obj, IS_IN_STATE, state) + temporal facts
    └── occurrences.addParticipant() → constructs: (participant, IS_INVOLVED_IN, occurrence)
    ↓
Portal REST/WebSocket
    ↓
Archivist (storage)
```

The SDK's value is in providing **semantic intelligence** - knowing what facts to create for domain operations and ensuring they form valid semantic patterns.

---

## 11. Important Semantic Patterns

### Classification Pattern

To classify an individual as a kind:
```typescript
// Fact: John is classified as Person
{
  lh_object_uid: JOHN_UID,
  rel_type_uid: 1225,  // is classified as
  rh_object_uid: PERSON_KIND_UID
}
```

### Specialization Pattern

To create a subtype:
```typescript
// Fact: Engineer is a specialization of Person
{
  lh_object_uid: ENGINEER_KIND_UID,
  rel_type_uid: 1146,  // is a specialization of
  rh_object_uid: PERSON_KIND_UID
}
```

### Aspect Possession Pattern

To give an entity a property:
```typescript
// Fact: Pump has aspect (the specific diameter instance)
{
  lh_object_uid: PUMP_UID,
  rel_type_uid: 1727,  // has aspect
  rh_object_uid: DIAMETER_INSTANCE_UID
}

// Fact: The diameter instance is classified as the Diameter kind
{
  lh_object_uid: DIAMETER_INSTANCE_UID,
  rel_type_uid: 1225,
  rh_object_uid: DIAMETER_KIND_UID
}

// Fact: The diameter is quantified as 100
{
  lh_object_uid: DIAMETER_INSTANCE_UID,
  rel_type_uid: 2044,  // is quantified as
  rh_object_uid: 100,  // or use rh_object_name for the value
  uom_uid: MILLIMETER_UID
}
```

### Involvement Pattern (Occurrences)

To involve an entity in an occurrence:
```typescript
// Fact: John is involved in Meeting-1
{
  lh_object_uid: JOHN_UID,
  rel_type_uid: 4767,  // is involved in
  rh_object_uid: MEETING_UID
}
```

---

## 12. Summary: Key Takeaways for SDK Development

1. **Portal is WebSocket-first** with REST as secondary. No generic "expression" primitives.

2. **Everything is facts** - triples with rich metadata. Entities don't have separate storage.

3. **Real UIDs exist** - Use 1146 for specialization, 1225 for classification, 1727 for aspects, etc.

4. **Pull/Push system** exists and works - use it for shaped data retrieval and object-to-fact transformation.

5. **SDK provides domain semantics** - Portal/Archivist are generic; SDK must encode "what does connecting two physical objects mean."

6. **Hierarchy is fundamental** - Specialization (1146) is the core organizing principle.

7. **No intention field** - The SDK planning doc's "statement/knowledge/requirement" intentions don't exist. Use `approval_status` if needed.

8. **Temporal context** - Use `effective_from`, `latest_update`, and validity context fields for temporal modeling.

9. **Collections for organization** - Facts belong to collections (domains). Use `collection_uid` for grouping.

10. **Names are denormalized** - Entity names are stored in facts for performance. The system resolves them automatically.

---

## Appendix A: Complete WebSocket Action Reference

### Fact Actions (FactActions)

```typescript
const FactActions = {
  // CRUD Operations
  CREATE: "fact:create",
  UPDATE: "fact:update",
  UPSERT: "fact:upsert",
  UPSERT_BATCH: "fact:upsertBatch",
  DELETE: "fact:delete",
  DELETE_BATCH: "fact:deleteBatch",
  GET: "fact:get",

  // Validated submission (preferred for new facts)
  SUBMIT_FACT: "fact:submitFact",
  SUBMIT_BATCH: "fact:submitBatch",
  VALIDATE: "fact:validate",

  // Triple-based operations (create/delete by subject-predicate-object)
  RELATE_BY_TRIPLE: "fact:relateByTriple",
  UNRELATE_BY_TRIPLE: "fact:unrelateByTriple",

  // Hierarchy queries
  GET_SUBTYPES: "fact:getSubtypes",
  GET_SUBTYPES_CONE: "fact:getSubtypesCone",
  GET_SUPERTYPES: "fact:getSupertypes",
  GET_SPECIALIZATION_HIERARCHY: "fact:getSpecializationHierarchy",
  GET_SPECIALIZATION_FACT: "fact:getSpecializationFact",
  GET_SPECIALIZATION_FACTS: "fact:getSpecializationFacts",

  // Classification queries
  GET_CLASSIFIED: "fact:getClassified",
  GET_CLASSIFICATION_FACT: "fact:getClassificationFact",
  GET_CLASSIFICATION_FACTS: "fact:getClassificationFacts",

  // Entity fact queries
  GET_DEFINITIVE: "fact:getDefinitive",
  GET_DEFINITIVE_BATCH: "fact:getDefinitiveBatch",
  GET_ALL_RELATED: "fact:getAllRelated",
  GET_FACTS_ABOUT_KIND: "fact:getFactsAboutKind",
  GET_FACTS_ABOUT_INDIVIDUAL: "fact:getFactsAboutIndividual",
  GET_FACTS_ABOUT_RELATION: "fact:getFactsAboutRelation",
  GET_FACTS_RELATING_ENTITIES: "fact:getFactsRelatingEntities",
  GET_RELATED_SUBTYPES_CONE: "fact:getRelatedSubtypesCone",

  // Semantic queries
  GET_QUALIFICATIONS: "fact:getQualifications",
  GET_SYNONYMS: "fact:getSynonyms",
  GET_INVERSES: "fact:getInverses",

  // Batch operations
  BATCH_GET: "fact:batch-get",
  COUNT: "fact:count",
};
```

### Fact Events (Broadcast to clients)

```typescript
const FactEvents = {
  CREATED: "fact:created",
  UPDATED: "fact:updated",
  DELETED: "fact:deleted",
  RETRIEVED: "fact:retrieved",
  ERROR: "fact:error",
};
```

### Message Schemas

#### Create/Submit Fact

```typescript
// Minimum required for fact creation
interface FactCreateMessage {
  lh_object_uid: number;   // Required
  rel_type_uid: number;    // Required
  rh_object_uid: number;   // Required
  // ... additional optional fields from Fact interface
}

// Full submission with validation
interface FactSubmitRequest {
  lh_object_uid: number;
  rel_type_uid: number;
  rh_object_uid: number;
  partial_definition?: string;
  full_definition?: string;
  collection_uid?: number;
  collection_name?: string;
  // ... all Fact fields are valid
}
```

#### Relate/Unrelate by Triple

```typescript
// Create fact by triple (with optional metadata)
interface FactTripleMessage {
  // Required core triple
  lh_object_uid: number;
  rel_type_uid: number;
  rh_object_uid: number;

  // Optional names (auto-looked up if not provided)
  lh_object_name?: string;
  rel_type_name?: string;
  rh_object_name?: string;

  // Optional definitions
  partial_definition?: string;
  full_definition?: string;

  // Optional collection
  collection_uid?: number;
  collection_name?: string;

  // Optional context
  lh_context_uid?: number;
  validity_context_uid?: number;

  // Optional roles
  lh_role_uid?: number;
  rh_role_uid?: number;

  // Optional cardinalities
  lh_cardinalities?: string;
  rh_cardinalities?: string;

  // Optional measurement
  uom_uid?: number;
  uom_name?: string;

  // Optional temporal
  effective_from?: string;
  latest_update?: string;

  // Optional metadata
  author?: string;
  approval_status?: string;
  remarks?: string;
}

// Delete by triple (only needs core triple)
interface UnrelateByTriple {
  lh_object_uid: number;
  rel_type_uid: number;
  rh_object_uid: number;
}
```

#### Hierarchy Queries

```typescript
// Query by UID
interface FactQueryMessage {
  uid: number;
  includeSubtypes?: boolean;
  maxDepth?: number;
}

// Related subtypes cone query
interface RelatedSubtypesConeQuery {
  lh_object_uid: number;
  rel_type_uid: number;
}
```

---

## Appendix B: SDK Development Checklist

When building the SDK, ensure you:

- [ ] **Use WebSocket as primary** - REST is secondary
- [ ] **Use real UIDs** - 1146, 1225, 1727, etc. (not placeholders)
- [ ] **Construct facts correctly** - All domain operations reduce to fact creation
- [ ] **Leverage Pull/Push** - Use existing shaped data operations
- [ ] **Handle temporary UIDs** - 1-99 for new entities, resolved on persist
- [ ] **Check hierarchy operations** - Specialization/classification are separate
- [ ] **No "intention" field** - Use approval_status if workflow needed
- [ ] **Use collections** - Group facts by domain/collection_uid
- [ ] **Handle events** - Subscribe to fact:created, fact:updated, etc.
- [ ] **Validate before submit** - Use fact:validate for pre-check

---

## Appendix C: Example SDK Implementation Pattern

```typescript
// SDK internal: Physical Object connect operation
async function connect(aUid: number, bUid: number, options?: ConnectOptions) {
  // Construct the fact that represents "A is connected to B"
  const fact: FactTripleMessage = {
    lh_object_uid: aUid,
    rel_type_uid: CONNECTED_TO_UID,  // SDK knows this UID
    rh_object_uid: bUid,

    // Optional metadata from SDK context
    collection_uid: options?.collectionUid,
    partial_definition: `${options?.aName || 'Object'} is connected to ${options?.bName || 'Object'}`,

    // Temporal context if provided
    effective_from: options?.startTime?.toISOString(),
  };

  // Use Portal's relate operation
  const result = await portal.emit('fact:relateByTriple', fact);

  return {
    factUid: result.data.fact_uid,
    connected: true,
  };
}
```

The SDK's value is translating domain operations ("connect these objects") into the correct fact patterns.
