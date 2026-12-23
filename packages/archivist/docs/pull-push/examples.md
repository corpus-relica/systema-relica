## Worked Examples

This section provides complete worked examples showing Pull and Push operations in action.

### Example 1: Simple Pull - Single Entity with Fields

**Scenario:** Retrieve a car entity with its basic properties.

**Database State:**
```sql
-- Fact table contains:
fact_uid | lh_object_uid | rel_type_uid | rh_object_uid | lh_object_name | rh_object_name
---------|---------------|--------------|---------------|----------------|---------------
600001   | 500123        | 1225         | 5192          | Camry          | Car
600002   | 500123        | 1726         | 500456        | Camry          | Toyota
```

**Pull Spec:**
```typescript
const spec = {
  name: { _field: 'lh_object_name' },
  type: { _field: 'rh_object_name' },
  manufacturer: {
    _via: 1726,
    name: { _field: 'rh_object_name' }
  }
};
```

**Pull Operation:**
```typescript
const result = await pullService.pull(500123, spec);
```

**Step-by-Step Execution:**

1. **Parse Spec:**
```typescript
ParsedSpec {
  root: {
    key: '__root__',
    path: [],
    fields: [
      { key: 'name', column: 'lh_object_name' },
      { key: 'type', column: 'rh_object_name' }
    ],
    children: [
      {
        key: 'manufacturer',
        via: 1726,
        reverse: false,
        array: false,
        path: [{ relTypeUid: 1726, reverse: false }],
        fields: [
          { key: 'name', column: 'rh_object_name' }
        ],
        children: []
      }
    ]
  },
  allowedEdges: [
    { pathPrefix: [], relTypeUid: 1726, reverse: false }
  ],
  maxDepth: 1
}
```

2. **Build Query:**
```sql
WITH RECURSIVE allowed_edges(path_prefix, rel_type_uid, reverse) AS (
  VALUES
    ('{}'::text[], 1726::bigint, false)
),
pull_tree AS (
  -- Base case
  SELECT f.*, ... , 1 AS depth
  FROM facts f
  JOIN allowed_edges ae ON ...
  WHERE f.lh_object_uid = 500123

  UNION ALL

  -- Recursive case (not reached - maxDepth = 1)
  ...
)
SELECT * FROM pull_tree;
```

3. **Query Results:**
```typescript
[
  {
    fact_uid: 600002,
    lh_object_uid: 500123,
    rel_type_uid: 1726,
    rh_object_uid: 500456,
    lh_object_name: 'Camry',
    rh_object_name: 'Toyota',
    path: ['F1726']
  }
]
```

4. **Index Facts:**
```typescript
IndexedFacts {
  byRelation: Map {
    'F:500123:1726' => [
      { fact_uid: 600002, lh_object_uid: 500123, rel_type_uid: 1726, rh_object_uid: 500456, ... }
    ]
  }
}
```

5. **Load Root Fact:**
```sql
SELECT * FROM facts
WHERE lh_object_uid = 500123
  AND rel_type_uid IN (1225, 1146, 1726)
ORDER BY CASE rel_type_uid WHEN 1225 THEN 0 ... END
LIMIT 1;

-- Returns:
{ fact_uid: 600001, lh_object_uid: 500123, rel_type_uid: 1225, rh_object_uid: 5192, lh_object_name: 'Camry', rh_object_name: 'Car' }
```

6. **Resolve Root Fields:**
```typescript
rootResult = {
  _uid: 500123,
  _factUid: 600001,
  name: { _factUid: 600001, value: 'Camry' },    // from lh_object_name
  type: { _factUid: 600001, value: 'Car' }       // from rh_object_name
};
```

7. **Resolve Child Node (manufacturer):**
```typescript
// Lookup: 'F:500123:1726'
// Facts found: [{ fact_uid: 600002, rh_object_uid: 500456, rh_object_name: 'Toyota', ... }]

manufacturer = {
  _uid: 500456,
  _factUid: 600002,
  name: { _factUid: 600002, value: 'Toyota' }  // from rh_object_name
};

rootResult.manufacturer = manufacturer;
```

8. **Final Result:**
```typescript
{
  _uid: 500123,
  _factUid: 600001,
  name: { _factUid: 600001, value: 'Camry' },
  type: { _factUid: 600001, value: 'Car' },
  manufacturer: {
    _uid: 500456,
    _factUid: 600002,
    name: { _factUid: 600002, value: 'Toyota' }
  }
}
```

---

### Example 2: Complex Pull - Nested Entities with Arrays

**Scenario:** Retrieve a manufacturer with multiple car models.

**Database State:**
```sql
-- Facts:
fact_uid | lh_object_uid | rel_type_uid | rh_object_uid | lh_object_name | rh_object_name
---------|---------------|--------------|---------------|----------------|---------------
600010   | 500456        | 1225         | 5001          | Toyota         | Manufacturer
600011   | 500123        | 1726         | 500456        | Camry          | Toyota
600012   | 500124        | 1726         | 500456        | Corolla        | Toyota
600013   | 500125        | 1726         | 500456        | Prius          | Toyota
600014   | 500123        | 1225         | 5192          | Camry          | Car
600015   | 500124        | 1225         | 5192          | Corolla        | Car
600016   | 500125        | 1225         | 5192          | Prius          | Car
```

**Pull Spec:**
```typescript
const spec = {
  name: { _field: 'lh_object_name' },
  vehicles: {
    _via: 1726,
    _reverse: true,  // Reverse: manufacturer ← vehicle
    _array: true,    // Multiple vehicles
    name: { _field: 'lh_object_name' }  // Vehicle name
  }
};
```

**Pull Operation:**
```typescript
const result = await pullService.pull(500456, spec);  // Pull manufacturer 500456
```

**Key Differences from Example 1:**

1. **Reverse Traversal:**
   - Normal: `manufacturer --1726--> vehicles`
   - Reverse: `vehicles --1726--> manufacturer` (traversed backwards)

2. **Array Result:**
   - `_array: true` means return all matching facts as array

**Step-by-Step Execution:**

1. **Allowed Edges:**
```typescript
allowedEdges: [
  { pathPrefix: [], relTypeUid: 1726, reverse: true }  // Note: reverse = true
]
```

2. **Query Results:**
```sql
-- Base case with reverse:
WHERE (ae.reverse = true AND f.rh_object_uid = 500456)
-- Returns facts where rh_object_uid = 500456 (manufacturer)

-- Results:
[
  { fact_uid: 600011, lh_object_uid: 500123, rel_type_uid: 1726, rh_object_uid: 500456, lh_object_name: 'Camry', path: ['R1726'] },
  { fact_uid: 600012, lh_object_uid: 500124, rel_type_uid: 1726, rh_object_uid: 500456, lh_object_name: 'Corolla', path: ['R1726'] },
  { fact_uid: 600013, lh_object_uid: 500125, rel_type_uid: 1726, rh_object_uid: 500456, lh_object_name: 'Prius', path: ['R1726'] }
]
```

3. **Index Facts:**
```typescript
// Direction: 'reverse' (path ends with 'R1726')
// Parent UID: 500456 (rh_object_uid for reverse)
// Key: 'R:500456:1726'

IndexedFacts {
  byRelation: Map {
    'R:500456:1726' => [
      { fact_uid: 600011, lh_object_uid: 500123, ... },
      { fact_uid: 600012, lh_object_uid: 500124, ... },
      { fact_uid: 600013, lh_object_uid: 500125, ... }
    ]
  }
}
```

4. **Resolve Array Node:**
```typescript
// Lookup: 'R:500456:1726'
// Facts found: 3 facts

// Process each fact:
vehicles = facts.map(fact => ({
  _uid: fact.lh_object_uid,  // For reverse: child is lh_object
  _factUid: fact.fact_uid,
  name: { _factUid: fact.fact_uid, value: fact.lh_object_name }
}));

// Result:
vehicles = [
  { _uid: 500123, _factUid: 600011, name: { _factUid: 600011, value: 'Camry' } },
  { _uid: 500124, _factUid: 600012, name: { _factUid: 600012, value: 'Corolla' } },
  { _uid: 500125, _factUid: 600013, name: { _factUid: 600013, value: 'Prius' } }
];
```

5. **Final Result:**
```typescript
{
  _uid: 500456,
  _factUid: 600010,
  name: { _factUid: 600010, value: 'Toyota' },
  vehicles: [
    { _uid: 500123, _factUid: 600011, name: { _factUid: 600011, value: 'Camry' } },
    { _uid: 500124, _factUid: 600012, name: { _factUid: 600012, value: 'Corolla' } },
    { _uid: 500125, _factUid: 600013, name: { _factUid: 600013, value: 'Prius' } }
  ]
}
```

**Key Observations:**
- Reverse traversal uses `rh_object_uid` as anchor (where manufacturer appears)
- Array processing maps over all matching facts
- Relation key uses 'R:' prefix for reverse direction
- Child UID extracted from `lh_object_uid` for reverse (opposite of forward)

---

### Example 3: Push with Placeholder UIDs - Creating New Entities

**Scenario:** Create a new car with a new manufacturer using Push.

**Push Spec:**
```typescript
const spec = {
  _type: [1225, 5192],  // Root is "Car" (relation 1225, type 5192)
  name: { _field: 'lh_object_name' },
  manufacturer: {
    _via: 1726,
    _type: [1225, 5001],  // Manufacturer type
    name: { _field: 'rh_object_name' }
  }
};
```

**Input Payload:**
```typescript
const payload = {
  _uid: 1,  // Placeholder UID for new car
  name: "Accord",
  manufacturer: {
    _uid: 2,  // Placeholder UID for new manufacturer
    name: "Honda"
  }
};
```

**Push Operation:**
```typescript
const { object, facts } = await pushService.scaffold(
  spec,
  payload,
  visibleCollections,
);
```

**Step-by-Step Execution:**

1. **Parse Spec:** (same as Pull - reuses parser)

2. **Create Allocator:**
```typescript
allocator = new PlaceholderAllocator(1, 99);
// Will allocate: 1, 2, 3, 4, 5, ... as needed
```

3. **Reserve Provided Placeholders:**
```typescript
// payload._uid = 1 → reserve(1)
// payload.manufacturer._uid = 2 → reserve(2)
allocator.used = {1, 2};
allocator.current = 3;
```

4. **Root Classification (_type at root level):**
```typescript
// spec._type = [1225, 5192]
// rootUid = 1 (placeholder - new entity)

classificationFactUid = allocator.next();  // 3
typeName = await fetchEntityName(5192);    // "Car"

rootClassificationDraft = {
  fact_uid: 3,
  lh_object_uid: 1,
  rel_type_uid: 1225,
  rh_object_uid: 5192,
  rh_object_name: "Car"
};

facts.push(rootClassificationDraft);
```

5. **Process Root Field (name):**
```typescript
// field.key = 'name'
// field.column = 'lh_object_name'
// value = "Accord"

// Use existing classificationDraft:
classificationDraft.lh_object_name = "Accord";

// Update entityNames:
entityNames.set(1, "Accord");

// Result scalar:
rootResult.name = { _factUid: 3, value: "Accord" };
```

6. **Process Child Node (manufacturer):**
```typescript
// node.via = 1726
// childUid = payload.manufacturer._uid = 2 (placeholder)

// Resolve fact UID:
factUid = await resolveFactUid({
  lh_object_uid: 1,  // Parent (car)
  rel_type_uid: 1726,
  rh_object_uid: 2,   // Child (manufacturer)
  // All placeholders → allocate new
});
// Result: { factUid: 4, wasExisting: false }

// Create relationship draft:
relationshipDraft = {
  fact_uid: 4,
  lh_object_uid: 1,
  rel_type_uid: 1726,
  rh_object_uid: 2
};
facts.push(relationshipDraft);

// Manufacturer classification (_type on node):
classificationFactUid = allocator.next();  // 5
typeName = await fetchEntityName(5001);    // "Manufacturer"

manufacturerClassificationDraft = {
  fact_uid: 5,
  lh_object_uid: 2,
  rel_type_uid: 1225,
  rh_object_uid: 5001,
  rh_object_name: "Manufacturer"
};
facts.push(manufacturerClassificationDraft);

// Process manufacturer name field:
manufacturerClassificationDraft.lh_object_name = "Honda";
entityNames.set(2, "Honda");

// Entity result:
manufacturer = {
  _uid: 2,
  _factUid: 4,
  name: { _factUid: 5, value: "Honda" }
};
rootResult.manufacturer = manufacturer;
```

7. **Collapse Drafts:**
```typescript
// Draft 1: { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, rh_object_name: "Car" }
// Draft 2: { fact_uid: 3, lh_object_name: "Accord" }
// Collapsed: { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, rh_object_name: "Car", lh_object_name: "Accord" }

facts = [
  { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, rh_object_name: "Car", lh_object_name: "Accord" },
  { fact_uid: 4, lh_object_uid: 1, rel_type_uid: 1726, rh_object_uid: 2 },
  { fact_uid: 5, lh_object_uid: 2, rel_type_uid: 1225, rh_object_uid: 5001, rh_object_name: "Manufacturer", lh_object_name: "Honda" }
];
```

8. **Scaffold Result:**
```typescript
{
  object: {
    _uid: 1,
    _factUid: 3,
    name: { _factUid: 3, value: "Accord" },
    manufacturer: {
      _uid: 2,
      _factUid: 4,
      name: { _factUid: 5, value: "Honda" }
    }
  },
  facts: [
    { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, rh_object_name: "Car", lh_object_name: "Accord" },
    { fact_uid: 4, lh_object_uid: 1, rel_type_uid: 1726, rh_object_uid: 2 },
    { fact_uid: 5, lh_object_uid: 2, rel_type_uid: 1225, rh_object_uid: 5001, rh_object_name: "Manufacturer", lh_object_name: "Honda" }
  ]
}
```

9. **Prepare for Persistence:**
```typescript
const draftsWithFlags = await prepareDraftsForPersist(facts);

// Step 1: Capture isNew (before mutation):
[
  { fact_uid: 3, lh_object_uid: 1, ..., isNew: true },   // 3 is placeholder
  { fact_uid: 4, lh_object_uid: 1, ..., isNew: true },   // 4 is placeholder
  { fact_uid: 5, lh_object_uid: 2, ..., isNew: true }    // 5 is placeholder
]

// Step 2: Collect temp UIDs:
tempUids = {1, 2, 3, 4, 5}

// Step 3: Allocate real UIDs:
uidMap = {
  1 → 700100,  // Car entity
  2 → 700101,  // Manufacturer entity
  3 → 700102,  // Car classification fact
  4 → 700103,  // Car-Manufacturer relationship fact
  5 → 700104   // Manufacturer classification fact
}

// Step 4: Replace UIDs:
[
  { fact_uid: 700102, lh_object_uid: 700100, rel_type_uid: 1225, rh_object_uid: 5192, ..., isNew: true },
  { fact_uid: 700103, lh_object_uid: 700100, rel_type_uid: 1726, rh_object_uid: 700101, isNew: true },
  { fact_uid: 700104, lh_object_uid: 700101, rel_type_uid: 1225, rh_object_uid: 5001, ..., isNew: true }
]
```

10. **Persist:**
```typescript
const result = await persist(draftsWithFlags);

// All have isNew: true → route to CREATE:
// 1. submitBinaryFact({ fact_uid: 700102, ... }) → INSERT
// 2. submitBinaryFact({ fact_uid: 700103, ... }) → INSERT
// 3. submitBinaryFact({ fact_uid: 700104, ... }) → INSERT

result = {
  created: [
    { fact_uid: 700102, ... },
    { fact_uid: 700103, ... },
    { fact_uid: 700104, ... }
  ],
  updated: [],
  failed: []
}
```

**Final Database State:**
```sql
fact_uid | lh_object_uid | rel_type_uid | rh_object_uid | lh_object_name | rh_object_name
---------|---------------|--------------|---------------|----------------|---------------
700102   | 700100        | 1225         | 5192          | Accord         | Car
700103   | 700100        | 1726         | 700101        | NULL           | NULL
700104   | 700101        | 1225         | 5001          | Honda          | Manufacturer
```

**Key Observations:**
- **Placeholder UIDs (1-5)** used during scaffold
- **Classification facts auto-generated** for `_type` directives
- **Draft collapsing** merged car name into classification fact
- **isNew flag** captured before UID resolution
- **All operations routed to CREATE** based on isNew flag

---

