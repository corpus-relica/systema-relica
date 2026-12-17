# Pull API Design Document

## Executive Summary

This document outlines the design of a Pull API for Archivist that enables efficient, single-query retrieval of nested domain objects from the fact-based knowledge graph. The API addresses the critical performance issues discovered during the Neo4j to PostgreSQL migration, where materializing domain objects required multiple round trips (the M+N problem).

## Problem Statement

### The Challenge

Domain applications need to work with hierarchical domain objects (e.g., Meetings with participants, temporal data, and information aspects), but the underlying data model consists of atomic facts in a triple/quad structure:

```sql
fact_uid | lh_object_uid | rel_type_uid | rh_object_uid | lh_object_name | rel_type_name | rh_object_name | ...metadata
---------|---------------|--------------|---------------|----------------|---------------|----------------|-------------
88888    | 1234         | 4872         | 5678          | "Q4 Meeting"   | "occurs during"| "Q4 Period"   | ...
88889    | 5678         | 1384         | 9012          | "Q4 Period"    | "start point" | "Start"       | ...
88890    | 9012         | 5025         | 11111         | "Start"        | "has value"   | "1704067200000"| ...
```

To construct a Meeting object, applications currently must:
1. Query for the meeting entity
2. Query for its temporal period
3. Query for the period's start and end points
4. Query for each point's values
5. Query for participants
6. Query for information aspects

This results in 6+ database round trips per object, leading to multi-second response times.

### Requirements

1. **Single Query Retrieval**: Materialize complete domain objects in one database query
2. **Flexible Specification**: Allow different shapes for different use cases
3. **Preserve Traceability**: Maintain fact UIDs for updates and debugging
4. **Semantic Clarity**: Present data with meaningful names, not just UIDs
5. **Bidirectional Capability**: Support both read (facts → object) and write (object → facts) transformations

## Conceptual Model

### Understanding the Data Model

The knowledge graph consists of facts (quads with metadata) stored in a relational table:

```typescript
interface Fact {
  fact_uid: number;           // Unique fact identifier
  lh_object_uid: number;      // Left-hand (subject) entity
  rel_type_uid: number;       // Relation type
  rh_object_uid: number;      // Right-hand (object) entity
  lh_object_name?: string;    // Denormalized subject name
  rh_object_name?: string;    // Denormalized object name
  // ... additional metadata
}
```

Key insights:
1. **Entities don't have properties** - everything is a relation (even names)
2. **Names are denormalized** - `lh_object_name` and `rh_object_name` provide convenient access
3. **Graph traversal via UIDs** - Follow relations by matching `rh_object_uid` to next `lh_object_uid`
4. **Semantic identity via UIDs** - UIDs are stable; names can change or have synonyms

### Real-World Example: Meeting Structure

Using a client application's actual Meeting implementation as our guide:

```typescript
// What the client application needs to construct
interface Meeting {
  id: number;
  title: string;
  location_in_time: {
    start_point: { value: string; uom: string; };
    end_point: { value: string; uom: string; };
  };
  participants: Array<{ id: number; name: string; }>;
  information: Array<{ content: string; }>;
}

// The graph relationships involved
Meeting (1234)
  ├─[4872: occurs during]→ Period (5678)
  │   ├─[1384: start point]→ Point (9012)
  │   │   └─[5025: has value]→ "1704067200000"
  │   └─[1281: end point]→ Point (9013)
  │       └─[5025: has value]→ "1704153600000"
  ├─[5644: involves]→ Person (2001) "John Smith"
  ├─[5644: involves]→ Person (2002) "Jane Doe"
  └─[5586: has information]→ Info (3001) "Quarterly review"
```

## Design Evolution

### Initial Approach: Direct UID Mapping

Our first approach used relation UIDs directly as keys:

```typescript
const pullSpec = {
  4872: {                    // occurrence during period
    1384: {                  // start point
      5025: ['value', 'uom'] // has value
    },
    1281: {                  // end point
      5025: ['value', 'uom']
    }
  },
  5644: '*',                 // all participants
  5586: '*'                  // all information
}
```

**Problems:**
- No semantic meaning in the result structure
- Difficult for applications to consume
- Relation UIDs exposed throughout

### Second Iteration: Semantic Names with Mapping

We considered separating traversal from mapping:

```typescript
const pullSpec = {
  traverse: { 4872: { 1384: { 5025: null } } },
  map: {
    "4872": "period",
    "4872.1384": "period.start_point",
    "4872.1384.5025": "period.start_point.value"
  }
}
```

**Problems:**
- Two-phase specification is complex
- Maintaining separate structures is error-prone
- Still doesn't address fact UID preservation

### Third Iteration: Hybrid Specification

We explored mixing semantic names with traversal instructions:

```typescript
const pullSpec = {
  period: {
    _via: 4872,
    start_point: {
      _via: 1384,
      value: { _via: 5025 }
    }
  }
}
```

**Better, but:**
- How to handle multiple values from same relation?
- Where do fact UIDs go in the result?
- How to specify which fields to extract?

## Final Design: Unified Spec with Metadata Preservation

### Spec Grammar and Structure

The Pull API spec uses a simple but powerful grammar with two node types:

#### Formal Grammar

```
node := leaf_node | branch_node

leaf_node := {
  _field: string,           // Column to extract (required)
  _via?: number,            // Optional relation UID to traverse
  _reverse?: boolean        // Optional: traverse in reverse direction
}

branch_node := {
  _via?: number,            // Optional relation UID to traverse
  _reverse?: boolean,       // Optional: traverse in reverse direction
  _array?: boolean,         // Optional: collect multiple results
  _type?: [number, number], // Optional: [relation_uid, type_uid] for classification (Push only)
  [property: string]: node  // Child nodes (user-defined property names)
}
```

#### Key Rules

1. **Node Type Determination**: Presence of `_field` determines if it's a leaf (extraction) or branch (traversal/structuring)
2. **Directives vs Properties**: Underscore-prefixed keys (`_via`, `_field`, `_array`, `_reverse`) are directives; everything else becomes a property in the result
3. **Context Inheritance**: Without `_via`, a node operates on the current context (root entity or last traversed fact)
4. **Flexible Syntax**: Multiple equivalent forms are acceptable if intent is unambiguous

### API Surface

The Pull API exposes a single method:

```typescript
// API Interface
interface PullAPI {
  pull(rootUid: number, spec: PullSpec): Promise<PullResult>;
}

// WebSocket action: 'pull:fetch'
const request = {
  rootUid: 1234,  // Required: entity to start from
  spec: { /* see below */ }
};

// REST via Portal: POST /model/pull
{
  "rootUid": 1234,
  "spec": { /* pull spec */ }
}

// Result primitives
type PullScalar = {
  _factUid: number;  // Always present, always references a real fact
  value: string | number | boolean | null;
};

type PullNode = PullScalar | PullEntity | PullNode[];

interface PullEntity {
  _uid?: number;
  _factUid?: number;  // Optional but never null when present
  [key: string]: PullNode | number | undefined;
}

type PullResult = PullEntity;
```

### The Pull Specification

The spec combines semantic naming, traversal instructions, and field extraction:

```typescript
const meetingPullSpec = {
  // Extract from root entity's classification/naming facts
  name: { _field: 'rh_object_name' },

  period: {
    _via: 4872,   // Traverse: Meeting→4872→Period
    name: { _field: 'rh_object_name' },  // Extract from the 4872 fact

    start_point: {
      _via: 1384,  // Traverse: Period→1384→StartPoint
      // Extract metadata from the 1384 fact itself
      timestamp: { _field: 'created_at' },
      fact_uid: { _field: 'fact_uid' },

      // Traverse another level for value and unit
      value: { _via: 5025, _field: 'rh_object_name' },
      uom: { _via: 5025, _field: 'uom_name' }
    },

    end_point: {
      _via: 1281,  // Traverse: Period→1281→EndPoint
      value: { _via: 5025, _field: 'rh_object_name' },
      uom: { _via: 5025, _field: 'uom_name' }
    }
  },

  participants: {
    _via: 5644,
    _array: true,  // Collect all matches
    name: { _field: 'rh_object_name' }
  },

  information: {
    _via: 5586,
    _array: true,
    content: { _field: 'rh_object_name' }
  }
}

// Example of reverse traversal: Find meetings a person participates in
const personPullSpec = {
  name: { _field: 'rh_object_name' },

  meetings_attended: {
    _via: 5644,
    _reverse: true,  // Find facts where person is RH object
    _array: true,
    title: { _field: 'lh_object_name' },  // Meeting is the LH
    date: {
      _via: 4872,  // From meeting, traverse to period
      _field: 'rh_object_name'
    }
  }
}
```

### The Result Structure

The result preserves semantic clarity while maintaining fact traceability through inline `_factUid` properties:

```typescript
{
  _uid: 1234,

  name: {
    _factUid: 77777,
    value: "Q4 Planning Meeting"
  },

  period: {
    _uid: 5678,
    _factUid: 88888,  // Meeting→Period fact

    name: {
      _factUid: 88888,  // Extracted from same fact
      value: "2024-Q4 Period"
    },

    start_point: {
      _uid: 9012,
      _factUid: 88889,  // Period→StartPoint fact

      value: {
        _factUid: 88890,  // StartPoint→Value fact
        value: "1704067200000"
      },

      uom: {
        _factUid: 88890,  // Same fact, different field
        value: "milliseconds"
      }
    },

    end_point: {
      _uid: 9013,
      _factUid: 88891,  // Period→EndPoint fact

      value: {
        _factUid: 88892,
        value: "1704153600000"
      },

      uom: {
        _factUid: 88892,
        value: "milliseconds"
      }
    }
  },

  participants: [
    {
      _uid: 2001,
      _factUid: 88893,
      name: {
        _factUid: 88893,
        value: "John Smith"
      }
    },
    {
      _uid: 2002,
      _factUid: 88894,
      name: {
        _factUid: 88894,
        value: "Jane Doe"
      }
    }
  ],

  information: [
    {
      _uid: 3001,
      _factUid: 88895,
      content: {
        _factUid: 88895,
        value: "Quarterly budget review and planning"
      }
    }
  ]
}
```

### Key Design Decisions

1. **Semantic Names as Primary Keys**: The spec uses meaningful names (period, participants) rather than UIDs
2. **`_via` for Traversal**: Explicitly marks relation UIDs to follow (forward or reverse)
3. **`_array` for Collections**: Indicates multiple values expected
4. **`_field` for Extraction**: Required for leaf nodes, specifies which fact column to extract
5. **`_reverse` for Backward Traversal**: Find facts where current entity is the RH object
6. **Inline `_factUid`**: Every traversal produces an object with `_factUid` for traceability
7. **Consistent Leaf Structure**: Scalar values wrapped in `{_factUid, value}` objects
8. **`_uid` Preservation**: Entity UIDs included for identity at each level
9. **Flexible Syntax**: Multiple equivalent forms accepted when intent is clear

### Directives as built

The design above is the starting point; this is what Archivist's `parsePullSpec` (`packages/archivist/src/pull/pull.parse.ts`) accepts today. A key starting with `_` is a directive, and an unknown one is ignored.

| Directive | On | Meaning |
|---|---|---|
| `_via: uid` | a node | Follow facts of this relation from the current thing (its LH; with `_reverse`, its RH). |
| `_reverse: true` | a node | Follow `_via` backwards: facts where the current thing is the RH. |
| `_array: true` | a node | Every fact found, as a list (`[]` when none); without it, the first. |
| `_field: column` | a leaf | A column of the fact that reached the node, as `{_factUid, value}`. At the top of the spec, a column of the root's defining fact (its 1225, else 1146, else 1726). |
| `_cone: true` | a node | Also follow the subtypes of `_via` (#823); `rel_type_name` shows each fact's own relation. |
| `_category: true` | a node, or the top of the spec | Add `_category: {uid, name}`, the thing's quintessential category from its own classification (#825). |
| `_type: [rel, kind]` | a node | Keep only the things classified (by `rel`) as `kind` or a subtype of it. Mostly for push. |
| `_recurse: true \| n` | a node | Repeat the enclosing node's shape along this node's `_via` (#1344, below). Pull only. |

#### `_recurse`: chains of unknown length

A chain such as an "occurs before" sequence (1388), a part tree (1190) or a taxonomy (1146) has no length a spec can know. A node with `_recurse` is a **step**: each thing it reaches gets the shape of the node that holds it (the *enclosing* node), including the step itself, so the chain is followed as far as it goes.

```js
// A scene, from its first beat: one beat's shape, repeated along 1388.
{
  kind: { _via: 1225, name: { _field: "rh_object_name" } },
  by:   { _via: 4761, _array: true, name: { _field: "rh_object_name" } },
  next: { _via: 1388, _recurse: true },
}

// A part tree, from the whole down.
{
  parts: {
    _via: 1190, _reverse: true, _array: true,
    name: { _field: "lh_object_name" },
    sub:  { _via: 1190, _reverse: true, _array: true, _recurse: true },
  },
}
```

- **The step:**
  - A step node carries only `_via`, `_reverse`, `_array`, `_cone` and `_recurse`; its shape comes from its enclosing node.
  - A node holds at most one step, and a node with `_type` can't be repeated.
  - `_recurse` can't sit at the top of the spec: put it on a child of the node to repeat.
  - Push refuses a spec with `_recurse`.
- **The answer equals the spec written out once per link**, with these exceptions:
  - Fields of a repeated *nested* node come from the fact that reached each thing, as in a written-out spec.
  - A step from the *root* repeats the root's top-level fields too, and each thing reads them from its own defining fact, as the root does.
- **`_recurse: n`** follows at most n steps along one chain. At the n-th thing the step's key is left out, as in a spec written out n times. This is not a cut, so nothing is marked.
- **Loops:** a step that comes back to a thing already on its own chain shows it once more, with its fields but no children, and `_loop: true`. A loop is not a cut.
- **Shared things:** a thing reached by two routes (a part of two wholes, a kind with two supertypes) is shown in full under each.
- **Server caps:**
  - At most 500 steps along one chain (`true`, or n above 500).
  - At most 2000 things reached by steps, counted both in what is fetched and in what the answer shows.
  - Where a cap cuts, the thing whose step stopped gets `_truncated: true` and `_truncatedReason: "depth" | "budget"`.
  - The cut is never an error: the answer is partial and says so.
- **Summary:** a pull with `_recurse` puts `_pull: {truncated, reason?, nodes}` on its root. `nodes` counts the things steps reached (loop marks included), and `reason` is `"budget"` if the budget cut anything, else `"depth"`.
- **Cost:**
  - The main query takes each step once.
  - Each further level is one query that pulls the shape from every thing the level reached (`= ANY($1)`), so a chain costs one small query per link and a branching tree one per depth.
  - A thing is fetched once per shape.
  - The code is `packages/archivist/src/pull/pull.recursion.ts`.

### Implementation Notes for MVP

#### Field Validation
Allowed columns for `_field` (whitelist for security):
- `rh_object_name`, `lh_object_name` - Entity names
- `rh_object_uid`, `lh_object_uid` - Entity UIDs
- `rel_type_name` - Relation type name
- `uom_name` - Unit of measure
- `precision` - Numeric precision
- `created_at`, `updated_at` - Timestamps
- `fact_uid` - Fact identifier
- `full_definition`, `partial_definition` - Text definitions

#### Edge Case Handling
- **Missing relations**: Omit keys entirely when traversal finds no facts (applies to both leaf and branch nodes)
- **Arrays with no results**: Branch nodes with `_array: true` always return `[]` (never omitted)
- **Consistent absence**: No key > null values; maintains `_factUid` always references real facts
- **Multiple facts same relation**: Without `_array`, take first (warn in dev)
- **Invalid `_via`**: Return error, don't silently skip
- **Depth exceeded**: Truncate at max depth (computed from spec); a `_recurse` step marks where a server cap cut it (`_truncated`, see "Directives as built")

## SQL Generation Strategy

The Pull API translates specs into PostgreSQL queries using:

### 1. Spec-Driven Query Construction

The parser analyzes the spec to determine:
- Maximum traversal depth (prevents runaway recursion)
- Required relation UIDs (constrains the CTE)
- Reverse vs forward traversals (flips LH/RH columns)
- Array collections (uses JSON aggregation)

### 2. Recursive CTEs for Traversal

```sql
-- Forward traversal (default)
WITH RECURSIVE pull_tree AS (
  -- Base: Root entity relations
  SELECT
    f.fact_uid,
    f.lh_object_uid as root_uid,
    f.rel_type_uid,
    f.rh_object_uid as target_uid,
    f.rh_object_name as target_name,
    0 as depth,
    ARRAY[f.rel_type_uid] as path
  FROM facts f
  WHERE f.lh_object_uid = $1
    AND f.rel_type_uid IN (4872, 5644, 5586)  -- From spec analysis

  UNION ALL

  -- Recursive: Follow nested specs
  SELECT
    f.fact_uid,
    pt.target_uid as root_uid,
    f.rel_type_uid,
    f.rh_object_uid as target_uid,
    f.rh_object_name as target_name,
    pt.depth + 1,
    pt.path || f.rel_type_uid
  FROM facts f
  JOIN pull_tree pt ON f.lh_object_uid = pt.target_uid
  WHERE pt.depth < 3  -- Computed from spec depth
    AND f.rel_type_uid IN (...)  -- Based on spec nesting
)

-- Reverse traversal (when _reverse: true)
WITH RECURSIVE pull_tree AS (
  SELECT
    f.fact_uid,
    f.rh_object_uid as root_uid,  -- Note: flipped
    f.rel_type_uid,
    f.lh_object_uid as target_uid,  -- Note: flipped
    f.lh_object_name as target_name,
    0 as depth,
    ARRAY[f.rel_type_uid] as path
  FROM facts f
  WHERE f.rh_object_uid = $1  -- Looking for facts where entity is RH
    AND f.rel_type_uid = 5644  -- e.g., "involves" relation
  -- ...
)
```

### 3. JSON Aggregation for Shaping

```sql
SELECT json_build_object(
  '_uid', root_uid,
  'name', json_build_object(
    '_factUid', MAX(CASE WHEN rel_type_uid = 5935 THEN fact_uid END),
    'value', MAX(CASE WHEN rel_type_uid = 5935 THEN target_name END)
  ),
  'participants', COALESCE(
    json_agg(
      CASE WHEN rel_type_uid = 5644 THEN
        json_build_object(
          '_uid', target_uid,
          '_factUid', fact_uid,
          'name', json_build_object(
            '_factUid', fact_uid,
            'value', target_name
          )
        )
      END
    ) FILTER (WHERE rel_type_uid = 5644),
    '[]'::json
  )
)
FROM pull_tree
GROUP BY root_uid;
```

## Implementation Examples

### Parser Logic

The parser walks the spec to build a traversal plan:

```typescript
interface TraversalNode {
  via?: number;           // Relation UID to traverse
  reverse?: boolean;      // Direction of traversal
  isArray?: boolean;      // Multiple results expected
  isLeaf?: boolean;       // Has _field (extraction node)
  field?: string;         // Column to extract
  children?: Map<string, TraversalNode>;
}

// Parser identifies node types
function parseNode(spec: any): TraversalNode {
  const hasField = '_field' in spec;

  if (hasField) {
    // Leaf node: extraction only
    return {
      isLeaf: true,
      field: spec._field,
      via: spec._via,
      reverse: spec._reverse
    };
  } else {
    // Branch node: may traverse and has children
    const children = new Map();
    for (const [key, value] of Object.entries(spec)) {
      if (!key.startsWith('_')) {
        children.set(key, parseNode(value));
      }
    }
    return {
      isLeaf: false,
      via: spec._via,
      reverse: spec._reverse,
      isArray: spec._array,
      children
    };
  }
}
```

### Common Spec Patterns

```typescript
// Pattern 1: Extract without traversal
{
  name: { _field: 'rh_object_name' }  // From root entity's naming fact
}

// Pattern 2: Traverse and extract from same fact
{
  period: {
    _via: 4872,
    created_at: { _field: 'created_at' },  // From the 4872 fact
    name: { _field: 'rh_object_name' }      // Also from 4872 fact
  }
}

// Pattern 3: Multi-level traversal
{
  period: {
    _via: 4872,
    start_point: {
      _via: 1384,
      value: { _via: 5025, _field: 'rh_object_name' }
    }
  }
}

// Pattern 4: Array collection
{
  participants: {
    _via: 5644,
    _array: true,
    name: { _field: 'rh_object_name' }
  }
}

// Pattern 5: Reverse traversal
{
  meetings_attended: {
    _via: 5644,
    _reverse: true,
    _array: true,
    title: { _field: 'lh_object_name' }
  }
}

// Pattern 6: Mixed extraction (same fact, different fields)
{
  temporal_value: {
    _via: 5025,
    amount: { _field: 'rh_object_name' },
    unit: { _field: 'uom_name' },
    precision: { _field: 'precision' }
  }
}
```

### Complete Request/Response Example

```typescript
// Request via WebSocket
socket.emit('pull:fetch', {
  rootUid: 1000000083,
  spec: {
    name: { _field: 'rh_object_name' },
    period: {
      _via: 4872,
      name: { _field: 'rh_object_name' },
      start_point: {
        _via: 1384,
        value: { _via: 5025, _field: 'rh_object_name' },
        uom: { _via: 5025, _field: 'uom_name' }
      }
    },
    participants: {
      _via: 5644,
      _array: true,
      name: { _field: 'rh_object_name' }
    }
  }
});

// Response
{
  "result": {
    "_uid": 1000000083,
    "name": {
      "_factUid": 77777,
      "value": "Q4 Planning Meeting"
    },
    "period": {
      "_uid": 5678,
      "_factUid": 88888,
      "name": {
        "_factUid": 88888,
        "value": "2024-Q4"
      },
      "start_point": {
        "_uid": 9012,
        "_factUid": 88889,
        "value": {
          "_factUid": 88890,
          "value": "1704067200000"
        },
        "uom": {
          "_factUid": 88890,
          "value": "milliseconds"
        }
      }
    },
    "participants": [
      {
        "_uid": 2001,
        "_factUid": 88893,
        "name": {
          "_factUid": 88893,
          "value": "John Smith"
        }
      },
      {
        "_uid": 2002,
        "_factUid": 88894,
        "name": {
          "_factUid": 88894,
          "value": "Jane Doe"
        }
      }
    ]
  }
}
```

## Bidirectional Transformation Considerations

### Forward Transformation (Facts → Object)
- ✅ Implemented via Pull API
- ✅ Single query retrieval
- ✅ Preserves fact UIDs for traceability

### Reverse Transformation (Object → Facts)

With inline `_factUid`, updates become straightforward:

```typescript
// User modifies object
meeting.period.start_point.value.value = "1704067300000";

// Fact UID is right there inline
const factUid = meeting.period.start_point.value._factUid; // 88890
const updateFact = {
  fact_uid: factUid,
  rh_object_name: "1704067300000"
};
```

### Type Classification for Push Operations

The `_type` directive (Push-only) enables proper ontological classification of new entities:

```typescript
_type: [relation_uid, type_uid]
```

Where `relation_uid` is one of:
- `1146`: "is a specialization of" - For **kind** relationships (subtype/supertype hierarchy)
- `1225`: "is classified as" - For **individual** instantiation from kinds
- `1726`: "is a qualification of" - For qualification relationships with aspects

Example spec with type information:
```typescript
const typedSpec = {
  participants: {
    _via: 5644,
    _array: true,
    _type: [1225, 730020],  // [is classified as, Person kind]
    name: { _field: 'rh_object_name' }
  },
  period: {
    _via: 4872,
    _type: [1225, 550520],  // [is classified as, Time Period kind]
    name: { _field: 'rh_object_name' },
    start_point: {
      _via: 1384,
      _type: [1225, 550540],  // [is classified as, Point in Time kind]
      value: { _via: 5025, _field: 'rh_object_name' }
    }
  }
}
```

This metadata ensures new entities are properly established in the semantic model's taxonomic hierarchy during Push operations. The Pull API ignores `_type` as it only reads existing, already-classified entities.

#### Classification Examples by Entity Type

**Individual Classification:**
```typescript
// New individual person
_type: [1225, 730020]  // [is classified as, Person]
```

**Kind Specialization:**
```typescript
// New subtype of Vehicle
_type: [1146, 730010]  // [is a specialization of, Vehicle]
```

**Aspect Qualification:**
```typescript
// New property aspect
_type: [1726, 550100]  // [is a qualification of, Property]
```

### Scaffolding Prototype (MVP)

An initial `PushService` mirrors the pull spec to synthesize fact drafts when the source data only exists as a rich object. It:

1. Walks the same specification tree, assigning placeholder UIDs from the 1–99 range
2. Annotates each object/value with inline `_uid` and `_factUid`
3. Emits a fact draft list (`fact_uid`, `lh_object_uid`, `rel_type_uid`, column payloads) suitable for demo insert scripts

The inline `_factUid` approach naturally handles scalar siblings (e.g., `.period.start_point.value` and `.period.start_point.uom`) sharing the same fact, and remains stable regardless of array ordering. Swap the placeholder allocator for `UIDService.reserveUID` and wrap the generated facts in transactions when hardening this into production writes.

**Challenges for Future Work:**
1. Detecting which fields changed
2. Handling cascading updates
3. Managing fact creation vs. updates
4. Optimistic locking strategies

## Implementation Roadmap

### Phase 1: MVP Pull API (Current)
- [x] Design spec format
- [x] Define result structure
- [ ] Implement SQL generation (respect spec-driven max depth)
- [ ] Create Pull Service
- [ ] Integration tests - MVP coverage:
  - **Depth handling**: Test 1, 2, 3 level traversals
  - **Array collections**: Verify `_array` with 0, 1, N results
  - **Reverse traversal**: Person→meetings attended pattern
  - **Inline _factUid**: Every object has fact traceability
  - **Leaf value structure**: All scalars in `{_factUid, value}` format
  - **Edge cases**: Missing relations, null handling
  - **Field validation**: Reject non-whitelisted columns
  - **Performance baseline**: <50ms for Meeting spec

### Phase 2: Optimization
- [ ] Query plan analysis
- [ ] Index optimization
- [ ] Caching strategy
- [ ] Batch pull operations

### Phase 3: Bidirectional Support
- [ ] Change detection
- [ ] Fact update generation
- [ ] Conflict resolution
- [ ] Transaction management

### Phase 4: Advanced Features
- [ ] GEL pattern integration (#403)
- [ ] Composition/fragments
- [ ] Conditional traversal
- [ ] Aggregation functions

## Trade-offs and Decisions

### What We're Optimizing For
1. **Read Performance**: Single query is paramount
2. **Developer Experience**: Semantic names over UIDs
3. **Debugging**: Fact traceability preserved
4. **Flexibility**: Specs can evolve without breaking changes

### What We're Trading Off
1. **Complexity**: Spec format has learning curve
2. **Verbosity**: `{ _factUid, value }` wrappers add payload overhead
3. **Write Complexity**: Updates require careful tracking
4. **Schema Lock-in**: Assumes denormalized names in facts table

### MVP Guardrails
1. **Spec-Limited Traversal**: Generate recursion depth directly from the pull spec to avoid silent truncation. A `_recurse` step (#1344) goes past the spec's depth, up to server caps that mark where they cut.
2. **Inline Fact Traceability**: Every traversal produces an object with `_factUid` - no complex path-based references.
3. **Consistent Structure**: All leaf values wrapped in `{_factUid, value}` objects for uniformity.
4. **Implementation Velocity**: Defer pagination/conditional traversal until after the demo; document these as known gaps for stakeholders.

### Integration Surface
- New WebSocket action `clarity/pull-fetch` exposes the API to client applications via Portal. Clarity orchestrates the call to Archivist's `pull:fetch`, keeping spec storage and caching centralized in the semantic layer.

## Success Metrics

1. **Performance**: <50ms for typical Meeting object
2. **Correctness**: All fact UIDs traceable
3. **Usability**: client applications can consume without transformation
4. **Scalability**: Handles 3+ levels of nesting
5. **Maintainability**: New relation types easily added

## Open Questions

1. Should `{ _factUid, value }` wrappers be optional for read-only use cases?
2. How to handle polymorphic relations (same UID, different target types)?
3. Should we support partial pulls for large collections?
4. How to version pull specs for backward compatibility?

## Conclusion

The Pull API design represents a pragmatic balance between the semantic richness needed by applications and the fact-based reality of the knowledge graph. By preserving fact UIDs while presenting semantic structure, we enable both efficient reads and traceable updates, setting the foundation for true bidirectional transformation in the future.
