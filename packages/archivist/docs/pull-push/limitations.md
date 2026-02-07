## Known Limitations

### Limitation 1: Reverse Traversal Not Supported in Push

**Status:** Not implemented

**Affected Operations:** Push/scaffold

**Description:**
Push cannot handle specs with `_reverse: true`. Attempting to scaffold with reverse traversals throws an error.

**Example:**
```typescript
const spec = {
  vehicles: {
    _via: 1726,
    _reverse: true,  // NOT SUPPORTED
    _array: true
  }
};

scaffold(spec, payload);  // Throws: "does not yet support _reverse traversals"
```

**Workaround:**
Structure input data to match forward traversal direction:
```typescript
// Instead of: manufacturer → vehicles (reverse)
// Use: vehicle → manufacturer (forward)
const payload = {
  _uid: 500123,  // Car
  manufacturer: { _via: 1726, _uid: 500456 }  // Forward reference
};
```

**Rationale:**
Reverse traversal in Push is complex because it requires determining which parent entities to update. Forward traversal has clear parent-child semantics.

**Planned Fix:** Issue #412 tracks reverse traversal support

---

### Limitation 2: 99 Entity Limit Per Push Operation

**Status:** By design

**Affected Operations:** Push/scaffold

**Description:**
Placeholder UID range [1, 99] limits creation to 99 new entities per Push operation.

**Example:**
```typescript
const payload = {
  items: Array.from({ length: 100 }, (_, i) => ({
    _uid: i + 1,  // 1-100
    name: `Item ${i}`
  }))
};

scaffold(spec, payload);  // Throws: "Placeholder UID range exhausted"
```

**Workaround:**
Batch large operations into chunks of ≤99 entities:
```typescript
const chunks = chunkArray(items, 99);
for (const chunk of chunks) {
  const { facts } = scaffold(spec, { items: chunk });
  await persist(await prepareDraftsForPersist(facts));
}
```

**Rationale:**
99 entities is sufficient for typical operations. Bulk imports should use specialized batching logic.

**Not Planned:** Limit is acceptable trade-off for synchronous scaffold benefits

---

### Limitation 3: No Partial Update Support

**Status:** By design (but could be enhanced)

**Affected Operations:** Push/update

**Description:**
Push updates ALL fields specified in spec, even if payload only provides some. Missing fields become null.

**Example:**
```typescript
// Existing fact: { fact_uid: 600001, lh_object_name: "Camry", partial_definition: "A sedan" }

const spec = {
  name: { _field: 'lh_object_name' },
  description: { _field: 'partial_definition' }
};

const payload = {
  _uid: 500123,
  _factUid: 600001,
  name: { _factUid: 600001, value: "Camry Hybrid" }
  // description omitted
};

push(spec, payload);
// Result: { lh_object_name: "Camry Hybrid", partial_definition: null }
// BUG: description unintentionally cleared!
```

**Workaround:**
Always provide all fields in update payloads:
```typescript
const current = await pull(uid, spec);
const updated = { ...current, name: { ...current.name, value: "Camry Hybrid" } };
push(spec, updated);
```

**Rationale:**
Spec defines complete object shape. Omitted fields are treated as intentionally null.

**Possible Enhancement:** Add `_partial: true` flag to spec for partial updates

---

### Limitation 4: Depth Limit on Pull Queries

**Status:** By design

**Affected Operations:** Pull/query

**Description:**
Pull query depth is limited to prevent infinite recursion on cyclic graphs.

**Example:**
```typescript
// Cyclic relationship: A → B → C → A
const spec = {
  child: {
    _via: 1146,
    child: {
      _via: 1146,
      child: {
        _via: 1146,
        child: {
          _via: 1146  // Depth = 4
          // Continues infinitely...
        }
      }
    }
  }
};

pull(rootUid, spec);  // Query limited to maxDepth (computed from spec)
```

**Behavior:**
Query traversal stops at computed maxDepth, preventing infinite loops.

**Workaround:**
Structure specs with finite depth, or use iterative pulls for deep traversal:
```typescript
let current = await pull(uid, { child: { _via: 1146 } });
for (let i = 0; i < 10; i++) {
  if (!current.child) break;
  current = await pull(current.child._uid, { child: { _via: 1146 } });
}
```

**Rationale:**
Infinite recursion would hang or crash PostgreSQL. Depth limit is safety mechanism.

**Not Planned:** Limit is necessary for database safety

---

### Limitation 5: No Transaction Support Across scaffold → persist

**Status:** Architectural limitation

**Affected Operations:** Push/persist

**Description:**
`scaffold()` and `persist()` are separate operations with no transaction spanning both.

**Example:**
```typescript
const { facts } = scaffold(spec, payload);  // No transaction
// ... other operations ...
const resolved = await prepareDraftsForPersist(facts);  // No transaction
await persist(resolved);  // Individual fact INSERTs/UPDATEs, possibly different transactions
```

**Impact:**
Partial failures can leave database in inconsistent state:
```typescript
persist([fact1, fact2, fact3]);
// fact1: SUCCESS (inserted)
// fact2: FAILURE (constraint violation)
// fact3: SUCCESS (inserted)
// Result: fact2 missing, relationships broken
```

**Workaround:**
Wrap persist in application-level transaction:
```typescript
await db.transaction(async (tx) => {
  for (const fact of resolved) {
    await factService.submitBinaryFact(fact, { transaction: tx });
  }
});
```

**Rationale:**
Transaction management is FactService responsibility, not PushService. Each fact is independent unit.

**Possible Enhancement:** Add transaction support to persist() signature

---

### Limitation 6: No Validation of Fact Semantics

**Status:** By design

**Affected Operations:** Push/scaffold, Pull/resolve

**Description:**
Pull/Push do not validate Gellish semantic rules (e.g., "Car must have exactly one manufacturer").

**Example:**
```typescript
// Invalid: Car with two manufacturers
const payload = {
  _uid: 1,
  _type: [1225, 5192],  // Car
  manufacturer1: { _via: 1726, _uid: 2 },
  manufacturer2: { _via: 1726, _uid: 3 }  // Same relation type!
};

scaffold(spec, payload);  // Succeeds - no validation
// Result: Two facts with same (lh, rel_type) - violates cardinality
```

**Impact:**
Invalid semantic graphs can be created, breaking Gellish constraints.

**Workaround:**
Implement validation layer above Push:
```typescript
function validateCar(payload) {
  if (payload.manufacturer1 && payload.manufacturer2) {
    throw new Error("Car can have only one manufacturer");
  }
  return push(spec, payload);
}
```

**Rationale:**
Pull/Push are transport mechanisms, not semantic validators. Validation is application/Clarity layer responsibility.

**Not Planned:** Semantic validation belongs in higher layers (Clarity, application logic)

---

### Limitation 7: Field Column Whitelist Restriction

**Status:** By design (security)

**Affected Operations:** Pull/parsePullSpec

**Description:**
Only predefined columns can be accessed via `_field` directive. Custom columns cannot be retrieved.

**Allowed Columns:**
```typescript
'rh_object_name', 'lh_object_name',
'rh_object_uid', 'lh_object_uid',
'rel_type_name', 'uom_name', 'uom_uid',
'precision', 'created_at', 'updated_at',
'fact_uid', 'full_definition', 'partial_definition'
```

**Example:**
```typescript
const spec = {
  customField: { _field: 'my_custom_column' }  // NOT ALLOWED
};

parsePullSpec(spec);  // Throws: "unsupported column 'my_custom_column'"
```

**Workaround:**
Cannot access custom columns via Pull. Must use direct SQL queries.

**Rationale:**
Whitelist prevents SQL injection and ensures only known-safe columns are accessed.

**Not Planned:** Security feature, intentionally restrictive

---

