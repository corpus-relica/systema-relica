## Pull Operation

### Pull Flow Diagram

```plantuml
@startuml Pull Operation Flow
!theme plain
skinparam sequenceMessageAlign center

participant "Client" as Client
participant "PullService" as PullService
participant "parsePullSpec" as Parser
participant "buildPullQuery" as Builder
participant "GraphService" as DB
participant "indexFacts" as Indexer
participant "resolveNode" as Resolver

Client -> PullService: pull(rootUid, spec)
activate PullService

== Parse Phase ==
PullService -> Parser: parsePullSpec(spec)
activate Parser
Parser -> Parser: Parse root fields
Parser -> Parser: Parse child nodes recursively
Parser -> Parser: Generate allowed edges
Parser -> Parser: Calculate max depth
Parser --> PullService: ParsedSpec {root, allowedEdges, maxDepth}
deactivate Parser

== Query Phase (if traversals exist) ==
alt allowedEdges.length > 0
    PullService -> Builder: buildPullQuery(allowedEdges, maxDepth)
    activate Builder
    Builder -> Builder: Build recursive CTE
    Builder -> Builder: Generate base case
    Builder -> Builder: Generate recursive case
    Builder --> PullService: SQL query string
    deactivate Builder

    PullService -> DB: execQuery(query, [rootUid])
    activate DB
    DB -> DB: Execute recursive CTE
    DB -> DB: Traverse fact graph
    DB -> DB: Filter by allowed edges
    DB --> PullService: FactRow[] with paths
    deactivate DB

    PullService -> PullService: normalizeFactRow() for each
    PullService -> Indexer: indexFacts(normalizedRows)
    activate Indexer
    Indexer -> Indexer: Extract direction from path
    Indexer -> Indexer: Compose relation keys
    Indexer -> Indexer: Build Map<key, FactRow[]>
    Indexer --> PullService: IndexedFacts
    deactivate Indexer
end

== Root Fact Loading (if root has fields) ==
alt Root has fields
    PullService -> DB: loadRootFact(rootUid)
    activate DB
    DB -> DB: Query classification fact
    DB -> DB: Order by priority (1225, 1146, 1726)
    DB --> PullService: Root FactRow
    deactivate DB
end

== Resolution Phase ==
PullService -> PullService: Create rootResult {_uid: rootUid}

loop For each root field
    PullService -> PullService: resolveField(field, rootFact)
    PullService -> PullService: Extract column value
    PullService -> PullService: Create PullScalar {_factUid, value}
    PullService -> PullService: Add to rootResult
end

loop For each child node
    PullService -> Resolver: resolveNode(node, rootUid, indexed)
    activate Resolver

    Resolver -> Resolver: Compose relation key
    Resolver -> Resolver: Lookup facts by key

    alt No facts found
        alt Node is array
            Resolver --> PullService: [] (empty array)
        else
            Resolver --> PullService: null
        end
    else Facts found
        alt Node is scalar
            Resolver -> Resolver: Extract field column value
            Resolver -> Resolver: Create PullScalar
            Resolver --> PullService: PullScalar
        else Node is entity
            Resolver -> Resolver: Determine childUid
            Resolver -> Resolver: Create PullEntity {_uid, _factUid}

            loop For each field in node
                Resolver -> Resolver: resolveField(field, fact)
                Resolver -> Resolver: Add to entity
            end

            loop For each child node (recursive)
                Resolver -> Resolver: resolveNode(childNode, childUid, indexed)
                Resolver -> Resolver: Add result to entity
            end

            alt Node is array
                Resolver -> Resolver: Map facts to entities
                Resolver --> PullService: PullEntity[]
            else
                Resolver --> PullService: PullEntity
            end
        end
    end

    deactivate Resolver
    PullService -> PullService: Add to rootResult (if not null or array)
end

PullService --> Client: PullResult
deactivate PullService

@enduml
```

### Pull Components

#### 1. parsePullSpec()

**Location:** `packages/archivist/src/pull/pull.parse.ts:54-185`

**Purpose:** Transform user-facing PullSpec into internal ParsedSpec representation optimized for query generation and resolution.

**Input:**
```typescript
interface PullSpec {
  _type?: [number, number];  // Optional root classification
  [key: string]: PullSpecEntry | [number, number] | undefined;
}

type PullSpecEntry = PullFieldSpec | PullNodeSpec;

interface PullFieldSpec {
  _field: string;  // Column name to extract
}

interface PullNodeSpec {
  _via: number;           // Relation type UID for traversal
  _reverse?: boolean;      // Traverse in reverse direction
  _array?: boolean;        // Expect multiple results
  _field?: string;         // For scalar nodes - column to extract
  _type?: [number, number]; // Grounding [relationUid, typeUid] where relationUid is one of 1146, 1225, or 1726
  [key: string]: PullSpecEntry | ...;  // Nested specs
}
```

**Output:**
```typescript
interface ParsedSpec {
  root: ParsedNode;           // Tree representation of spec
  allowedEdges: AllowedEdge[]; // Edges for query generation
  maxDepth: number;           // Maximum traversal depth
}

interface ParsedNode {
  key: string;
  via?: number;
  reverse?: boolean;
  array?: boolean;
  fieldColumn?: string;
  scalar?: boolean;
  type?: [number, number];
  path: PathStep[];
  children: ParsedNode[];
  fields: ParsedField[];
}
```

**Key Logic:**

1. **Field Detection:**
```typescript
function isFieldSpec(value: PullSpecEntry): value is PullFieldSpec {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  return keys.every((key) => key === '_field');
}
```

2. **Edge Generation:**
```typescript
const addEdge = (pathPrefix: PathStep[], relTypeUid: number, reverse: boolean) => {
  const key = `${serializePath(pathPrefix)}:${relTypeUid}:${reverse ? 'R' : 'F'}`;
  if (!edgeKey.has(key)) {
    allowedEdges.push({ pathPrefix, relTypeUid, reverse });
    edgeKey.add(key);
  }
};
```

3. **Column Validation:**
```typescript
const ALLOWED_FIELD_COLUMNS = new Set<string>([
  'rh_object_name', 'lh_object_name',
  'rh_object_uid', 'lh_object_uid',
  'rel_type_name', 'uom_name', 'uom_uid',
  'precision', 'created_at', 'updated_at',
  'fact_uid', 'full_definition', 'partial_definition',
]);
```

**Design Notes:**
- **Whitelist approach** for field columns prevents SQL injection and ensures only valid columns are accessed
- **Path serialization** creates unique edge identifiers for deduplication
- **Scalar detection** optimizes resolution by identifying leaf nodes early

---

#### 2. buildPullQuery()

**Location:** `packages/archivist/src/pull/pull.parse.ts:187-205`

**Purpose:** Generate PostgreSQL recursive CTE query for efficient graph traversal in a single database round trip.

**Input:**
```typescript
edges: AllowedEdge[]  // Permitted traversal edges
maxDepth: number      // Maximum recursion depth
```

**Output:**
```typescript
string  // Complete SQL query with recursive CTE
```

**Key Logic:**

The generated query has three parts:

1. **Allowed Edges CTE:**
```sql
WITH RECURSIVE allowed_edges(path_prefix, rel_type_uid, reverse) AS (
  VALUES
    ('{}'::text[], 1146::bigint, false),
    (ARRAY['F1146']::text[], 1726::bigint, false)
    -- ... more edges
)
```

2. **Base Case** - Facts directly connected to root:
```sql
pull_tree AS (
  SELECT
    f.*,
    CASE WHEN ae.reverse THEN f.lh_object_uid ELSE f.rh_object_uid END AS current_uid,
    ARRAY[(CASE WHEN ae.reverse THEN 'R' ELSE 'F' END) || f.rel_type_uid::text] AS path,
    1 AS depth
  FROM facts f
  JOIN allowed_edges ae
    ON cardinality(ae.path_prefix) = 0
   AND ae.rel_type_uid = f.rel_type_uid
  WHERE (ae.reverse = false AND f.lh_object_uid = $1)
     OR (ae.reverse = true AND f.rh_object_uid = $1)
```

3. **Recursive Case** - Traverse deeper into graph:
```sql
  UNION ALL

  SELECT
    f.*,
    CASE WHEN ae.reverse THEN f.lh_object_uid ELSE f.rh_object_uid END AS current_uid,
    pt.path || ARRAY[(CASE WHEN ae.reverse THEN 'R' ELSE 'F' END) || f.rel_type_uid::text],
    pt.depth + 1
  FROM pull_tree pt
  JOIN allowed_edges ae
    ON ae.path_prefix = pt.path
  JOIN facts f
    ON f.rel_type_uid = ae.rel_type_uid
   AND (
      (ae.reverse = false AND f.lh_object_uid = pt.current_uid)
      OR (ae.reverse = true AND f.rh_object_uid = pt.current_uid)
    )
  WHERE cardinality(pt.path) < $maxDepth
)
```

**Example Edge Encoding:**
```typescript
// Spec: { vehicles: { _via: 1146, manufacturer: { _via: 1726 } } }
//
// Allowed Edges:
// 1. ([], 1146, false)           - Root → vehicles
// 2. (['F1146'], 1726, false)    - vehicles → manufacturer
//
// Query VALUES:
// ('{}'::text[], 1146::bigint, false),
// (ARRAY['F1146']::text[], 1726::bigint, false)
```

**Design Notes:**
- **Single query** retrieves entire subgraph - eliminates N+1 query problem
- **Path tracking** enables direction detection during indexing
- **Depth limit** prevents infinite recursion on cyclic graphs
- **Edge filtering** at SQL level is more efficient than application-level filtering

---

#### 3. indexFacts()

**Location:** `packages/archivist/src/pull/pull.service.ts:145-159`

**Purpose:** Index query results by relation key for O(1) lookup during recursive resolution.

**Input:**
```typescript
rows: FactRow[]  // Results from pull query
```

**Output:**
```typescript
interface IndexedFacts {
  byRelation: Map<string, FactRow[]>;
}
```

**Implementation:**
```typescript
function indexFacts(rows: FactRow[]): IndexedFacts {
  const byRelation = new Map<string, FactRow[]>();

  rows.forEach((row) => {
    const direction = getDirectionFromPath(row.path ?? []);
    const parentUid = direction === 'reverse' ? row.rh_object_uid : row.lh_object_uid;
    const key = composeRelationKey(direction === 'reverse', parentUid, row.rel_type_uid);

    if (!byRelation.has(key)) {
      byRelation.set(key, []);
    }
    byRelation.get(key)!.push(row);
  });

  return { byRelation };
}
```

**Direction Detection:**
```typescript
function getDirectionFromPath(path: string[]): 'forward' | 'reverse' {
  const last = path[path.length - 1] ?? '';
  return last.startsWith('R') ? 'reverse' : 'forward';
}
```

**Example:**
```typescript
// Fact: (500123, 1146, 500456) with path ['F1146']
// Direction: 'forward' (path ends with 'F1146')
// Parent UID: 500123 (lh_object_uid for forward)
// Key: "F:500123:1146"

// Fact: (500789, 1726, 500123) with path ['R1726']
// Direction: 'reverse' (path ends with 'R1726')
// Parent UID: 500123 (rh_object_uid for reverse)
// Key: "R:500123:1726"
```

**Design Notes:**
- **Parent-centric indexing** - Key uses parent's UID, not child's
- **Direction prefix** distinguishes forward/reverse traversals of same relation type
- **Array grouping** - Multiple facts with same key stored in array for `_array` nodes

---

#### 4. composeRelationKey()

**Location:** `packages/archivist/src/pull/pull.service.ts:166-168`

**Purpose:** Generate unique identifier for fact lookups during resolution.

**Implementation:**
```typescript
function composeRelationKey(reverse: boolean, parentUid: number, relTypeUid: number): string {
  return `${reverse ? 'R' : 'F'}:${parentUid}:${relTypeUid}`;
}
```

**Key Format:**
```
"F:500123:1146"  // Forward: parent 500123 via relation 1146
"R:500789:1726"  // Reverse: parent 500789 via relation 1726 (reversed)
```

**Uniqueness Guarantee:**
For a given parent entity and relation type, there can be:
- **One forward key** - `F:parentUid:relTypeUid`
- **One reverse key** - `R:parentUid:relTypeUid`

These are distinct even if the relation type is the same, because direction matters.

**Example:**
```typescript
// Entity 500123 has:
// - Forward relation 1146 to multiple children (vehicles)
// - Reverse relation 1726 from a parent (manufacturer)

// Keys:
"F:500123:1146" → [fact1, fact2, fact3]  // Multiple vehicles
"R:500123:1726" → [fact4]                // One manufacturer
```

---

#### 5. resolveNode()

**Location:** `packages/archivist/src/pull/pull.service.ts:176-228`

**Purpose:** Recursively build result tree by resolving nodes from indexed facts.

**Input:**
```typescript
interface ResolveNodeParams {
  node: ParsedNode;      // Spec node to resolve
  parentUid: number;     // Parent entity UID
  indexed: IndexedFacts; // Indexed fact lookup
}
```

**Output:**
```typescript
type PullNode = PullScalar | PullEntity | PullNode[] | null;
```

**Implementation:**
```typescript
function resolveNode(params: ResolveNodeParams): PullNode {
  const { node, parentUid, indexed } = params;

  if (typeof node.via !== 'number') {
    return null;
  }

  const key = composeRelationKey(node.reverse === true, parentUid, node.via);
  const facts = indexed.byRelation.get(key) ?? [];

  if (facts.length === 0) {
    return node.array ? [] : null;
  }

  const processFact = (fact: FactRow): PullNode => {
    if (node.scalar) {
      return createScalar(
        fact.fact_uid,
        extractColumnValue(fact, node.fieldColumn ?? 'rh_object_name')
      );
    }

    const childUid = node.reverse === true ? fact.lh_object_uid : fact.rh_object_uid;
    const result: PullEntity = {
      _uid: childUid,
      _factUid: fact.fact_uid,
    };

    node.fields.forEach((field) => {
      const fieldValue = resolveField({ field, fact });
      result[field.key] = fieldValue;
    });

    node.children.forEach((childNode) => {
      const childResult = resolveNode({
        node: childNode,
        parentUid: childUid,
        indexed,
      });

      if (childResult !== null || childNode.array) {
        result[childNode.key] = childResult;
      }
    });

    return result;
  };

  if (node.array) {
    return facts.map((fact) => processFact(fact));
  }

  return processFact(facts[0]);
}
```

**Resolution Logic:**

1. **Lookup Facts:**
   - Compose relation key from parent + relation type + direction
   - Retrieve facts from index (O(1) lookup)

2. **Handle Empty Results:**
   - Array nodes return `[]`
   - Singular nodes return `null`

3. **Scalar Nodes:**
   - Extract column value from fact
   - Return `{_factUid, value}`

4. **Entity Nodes:**
   - Determine child UID based on direction
   - Resolve fields from fact columns
   - Recursively resolve child nodes
   - Build entity object with `_uid` and `_factUid`

5. **Array Handling:**
   - Map over all matching facts
   - Each fact becomes one array element

**Example:**
```typescript
// Spec: { manufacturer: { _via: 1726, name: { _field: 'rh_object_name' } } }
// Parent UID: 500123
// Indexed facts: "F:500123:1726" → [fact{lh:500123, rel:1726, rh:500789}]

// Resolution:
// 1. key = "F:500123:1726"
// 2. facts = [fact]
// 3. childUid = fact.rh_object_uid = 500789
// 4. result = { _uid: 500789, _factUid: fact.fact_uid }
// 5. Resolve 'name' field → {_factUid, value: "Toyota"}
// 6. result.name = {_factUid, value: "Toyota"}
// 7. Return result
```

---

### Pull Design Decisions

#### Decision 1: Recursive CTE vs N+1 Queries

**Decision:** Use PostgreSQL recursive CTE for graph traversal

**Alternatives Considered:**
1. **N+1 queries** - Query each level separately
2. **Bulk fetch** - Fetch all possible facts, filter in memory
3. **Recursive CTE** - Single query with recursion ✓

**Trade-off Analysis:**

✅ **Pros:**
- Single database round trip (minimal latency)
- PostgreSQL optimizes CTEs efficiently
- Depth limit prevents infinite recursion
- Edge filtering at database level (fast)
- Scales well with deep graphs

❌ **Cons:**
- Complex SQL harder to debug
- Less flexible than application-level traversal
- Requires PostgreSQL (not database-agnostic)

**Why Recursive CTE Won:**
Performance is critical for graph traversal. A 5-level deep graph with 3 children per level would require:
- **N+1 approach:** 1 + 3 + 9 + 27 + 81 = 121 queries
- **CTE approach:** 1 query

The SQL complexity is acceptable given strong test coverage and significant performance gains.

---

#### Decision 2: Fact Indexing Strategy

**Decision:** Index by `(direction, parentUid, relTypeUid)` key

**Alternatives Considered:**
1. **Triple index** `(lh_uid, rel_uid, rh_uid)` - Exact fact lookup
2. **Parent-centric index** `(direction, parentUid, relTypeUid)` ✓
3. **No indexing** - Linear search through facts

**Trade-off Analysis:**

✅ **Pros:**
- O(1) lookup during recursive resolution
- Natural parent → children traversal pattern
- Supports both forward and reverse directions
- Minimal memory overhead (just a Map)

❌ **Cons:**
- Requires direction extraction from path
- String key concatenation overhead
- Doesn't support exact fact lookup (not needed for Pull)

**Why Parent-Centric Won:**
Pull resolution follows parent → children pattern. The key must identify "all facts from parent X via relation Y". Direction prefix handles bidirectional traversal. String keys are negligible overhead compared to database queries saved.

---

#### Decision 3: Relation Key Format

**Decision:** `"{direction}:{parentUid}:{relTypeUid}"`

**Alternatives Considered:**
1. **Composite object key** `{direction, parentUid, relTypeUid}` - Type-safe
2. **String concatenation** `"{direction}:{parentUid}:{relTypeUid}"` ✓
3. **Tuple array** `[direction, parentUid, relTypeUid]` - Ordered

**Trade-off Analysis:**

✅ **Pros:**
- Human-readable for debugging ("F:500123:1146")
- Efficient Map key (string primitive)
- Unambiguous parsing (colons separate components)
- Direction prefix enables visual inspection

❌ **Cons:**
- String concatenation cost
- No type safety (runtime parsing needed)
- Larger memory than integer hash

**Why String Format Won:**
Debugging is important. When inspecting indexed facts in a debugger, seeing `"F:500123:1146"` immediately reveals the traversal direction, parent, and relation. The concatenation cost is negligible (3 parts, 2 separators) compared to lookup benefits. String keys work perfectly with JavaScript Map.

---

#### Decision 4: Scalar Node Detection

**Decision:** Detect scalar nodes during parsing, not resolution

**Alternatives Considered:**
1. **Runtime detection** - Check during resolution if node is scalar
2. **Parse-time detection** - Set `node.scalar = true` during parsing ✓
3. **Explicit flag** - Require `_scalar: true` in spec

**Trade-off Analysis:**

✅ **Pros:**
- Resolution logic simplified (no conditionals needed)
- Parsing happens once, resolution happens for every fact
- Clear intent in ParsedNode structure
- Enables optimization opportunities

❌ **Cons:**
- Parsing becomes slightly more complex
- Two sources of truth (spec + parsed node)

**Why Parse-Time Won:**
Parsing happens once per Pull operation, but resolution happens recursively for every node. Moving the detection to parse time means:
```typescript
// Parse time (once):
node.scalar = typeof node.fieldColumn === 'string'
  && node.children.length === 0
  && node.fields.length === 0;

// Resolution time (many times):
if (node.scalar) {
  // Fast path - no conditionals
  return createScalar(...);
}
```

This avoids redundant checks during hot resolution loops.

---

#### Decision 5: Null vs Omit for Missing Nodes

**Decision:** Return `null` for singular nodes, omit key from parent object

**Alternatives Considered:**
1. **Always include key with null** - `{ child: null }`
2. **Omit key entirely** ✓ - `{}`
3. **Undefined value** - `{ child: undefined }`

**Trade-off Analysis:**

✅ **Pros:**
- Cleaner result objects (no null clutter)
- Easier to check for presence: `if (obj.child)`
- Smaller JSON payloads
- Natural JavaScript semantics

❌ **Cons:**
- Caller can't distinguish "not specified in spec" from "no data exists"
- Inconsistent with arrays (always include, even if empty)

**Why Omit Won:**
The spec already defines what keys should exist. If a key is in the spec but has no data, it's more useful to omit it than include `null`. This aligns with JavaScript conventions and makes result objects cleaner:

```typescript
// Better (omitted):
{ _uid: 500123, name: {...} }

// Worse (null):
{ _uid: 500123, name: {...}, manufacturer: null, category: null }
```

**Exception:** Arrays are always included (even if empty) because `[]` is semantically different from "not specified".

---

